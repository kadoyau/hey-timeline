import streamDeck from "@elgato/streamdeck";

import { NowKey } from "./actions/now-key";
import { TimelineDial } from "./actions/timeline-dial";

streamDeck.actions.registerAction(new NowKey());
streamDeck.actions.registerAction(new TimelineDial());
streamDeck.connect();
