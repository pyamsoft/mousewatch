/*
 * Copyright 2025 pyamsoft
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {
  Client,
  GatewayIntentBits,
  Message,
  MessageReaction,
  PartialMessage,
  PartialMessageReaction,
  Partials,
  PartialUser,
  User,
} from "discord.js";
import { BotConfig } from "../config";
import { newLogger } from "./logger";
import { createMessageCache } from "./message/MessageCache";
import {
  KeyedMessageHandler,
  MessageHandler,
  ReactionHandler,
} from "./message/MessageHandler";
import { handleBotMessage, handleBotMessageReaction } from "./message/messages";
import { generateRandomId } from "./model/id";
import { Listener, newListener } from "./model/listener";
import { MessageEventType, MessageEventTypes } from "./model/MessageEventType";

const logger = newLogger("DiscordBot");

export interface DiscordBot {
  login: () => Promise<boolean>;

  addHandler: (
    type: MessageEventType,
    handler: MessageHandler | ReactionHandler,
  ) => string;

  removeHandler: (id: string) => boolean;

  watchMessages: (onStop: () => void) => Listener;
}

export const initializeBot = function (config: BotConfig): DiscordBot {
  // This does exist in the source?
  // noinspection JSUnresolvedReference
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,

      // Needed to read messages
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.DirectMessages,

      // Needed for reactions
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.DirectMessageReactions,

      // Need to read message content
      GatewayIntentBits.MessageContent,
    ],
    partials: [Partials.Message, Partials.Channel],
  });

  const handlers: Record<string, KeyedMessageHandler | undefined> = {};
  const messageCache = createMessageCache();

  // Keep this cached to avoid having to recalculate it each time
  let handlerList: KeyedMessageHandler[] = [];

  const messageHandler = function (message: Message | PartialMessage) {
    handleBotMessage(config, MessageEventTypes.CREATE, message, undefined, {
      handlers: handlerList,
      cache: messageCache,
    });
  };

  const messageUpdateHandler = function (
    oldMessage: Message | PartialMessage,
    newMessage: Message | PartialMessage,
  ) {
    handleBotMessage(config, MessageEventTypes.UPDATE, newMessage, oldMessage, {
      handlers: handlerList,
      cache: messageCache,
    });
  };

  const messageReactionHandler = function (
    reaction: MessageReaction | PartialMessageReaction,
    user: User | PartialUser,
  ) {
    handleBotMessageReaction(
      config,
      MessageEventTypes.REACTION,
      reaction,
      user,
      {
        handlers: handlerList,
        cache: messageCache,
      },
    );
  };

  return Object.freeze({
    addHandler: function (
      type: MessageEventType,
      handler: MessageHandler | ReactionHandler,
    ) {
      const id = generateRandomId();
      handlers[id] = { id, handler, type };
      logger.log("Add new handler: ", handlers[id]);
      handlerList = Object.values(handlers).filter((h) => !!h);
      return id;
    },
    removeHandler: function (id: string) {
      if (handlers[id]) {
        logger.log("Removed handler: ", handlers[id]);
        handlers[id] = undefined;
        handlerList = Object.values(handlers).filter((h) => !!h);
        return true;
      } else {
        return false;
      }
    },
    watchMessages: function (onStop: () => void) {
      const readyHandler = function () {
        logger.log("Bot is ready!");
        logger.log("Watch for messages");

        client.on(MessageEventTypes.CREATE, messageHandler);
        client.on(MessageEventTypes.UPDATE, messageUpdateHandler);

        client.on(MessageEventTypes.REACTION, messageReactionHandler);
      };

      let stopped = false;
      const stopWatching = function () {
        if (stopped) {
          return;
        }
        stopped = true;

        logger.log("Stop watching for messages");
        client.off("clientReady", readyHandler);

        client.off(MessageEventTypes.CREATE, messageHandler);
        client.off(MessageEventTypes.UPDATE, messageUpdateHandler);

        client.off(MessageEventTypes.REACTION, messageReactionHandler);

        client.off("error", errorHandler);
        client.off("invalidated", invalidatedHandler);
        onStop();
      };

      // discord.js recovers from client errors on its own, keep handling messages
      const errorHandler = function (error: Error) {
        logger.error(error, "BOT ERROR");
      };

      // The session cannot be resumed, so shut down and let the process supervisor restart
      const invalidatedHandler = function () {
        logger.error(new Error("Session invalidated"), "BOT INVALIDATED");
        stopWatching();
        client
          .destroy()
          .catch((e) => {
            logger.error(e, "Failed destroying client");
          })
          .finally(() => {
            process.exit(1);
          });
      };

      client.on("error", errorHandler);
      client.on("invalidated", invalidatedHandler);

      logger.log("Wait until bot is ready");
      client.once("clientReady", readyHandler);
      return newListener(stopWatching);
    },
    login: async function () {
      const { token } = config;
      return client
        .login(token)
        .then(() => {
          logger.log("Bot logged in!");
          return true;
        })
        .catch((e) => {
          logger.error(e, "Error logging in");
          return false;
        });
    },
  });
};
