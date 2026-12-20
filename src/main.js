import "./css/app.css";
import { COLLECTIONS, Quran } from "./js/collections.js";
import { bootApp } from "./js/app.js";

// Keep convenient read-only debug hooks without leaking internal API keys (there are none).
window.COLLECTIONS = COLLECTIONS;
window.Quran = Quran;

bootApp();
