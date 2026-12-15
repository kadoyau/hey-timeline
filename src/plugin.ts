import streamDeck from "@elgato/streamdeck";

import { NowKey } from "./actions/now-key";
import { TimelineDial } from "./actions/timeline-dial";
import { startRuntime } from "./calendar/runtime";

streamDeck.actions.registerAction(new NowKey());
streamDeck.actions.registerAction(new TimelineDial());
await streamDeck.connect();
await startRuntime();
