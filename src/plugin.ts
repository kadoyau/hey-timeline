import streamDeck from "@elgato/streamdeck";

import { TimelineDial } from "./actions/timeline-dial";
import { startRuntime } from "./calendar/runtime";

streamDeck.actions.registerAction(new TimelineDial());
await streamDeck.connect();
await startRuntime();
