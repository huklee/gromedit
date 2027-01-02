// Where things are. Tests point the TRIP_ variables at copies.
import os from 'node:os';
import path from 'node:path';
export const DIR = path.dirname(import.meta.dirname), WEB = path.join(DIR, 'web'), PORT = +process.env.PORT || 58462;
export const PYTHON = path.join(DIR, '.venv/bin/python');
export const PROJECTS = process.env.TRIP_PROJECTS || path.join(DIR, 'projects'), OUT = process.env.TRIP_OUT || path.join(WEB, 'data/samples');
export const PIECES = process.env.TRIP_PIECES || path.join(DIR, 'out/pieces'), UPLOADS = process.env.TRIP_UPLOADS || path.join(DIR, 'out/uploads'), MUSIC = process.env.TRIP_MUSIC || path.join(DIR, 'out/music');
export const TRIPS = path.join(PROJECTS, 'trips'), LIBRARY = process.env.TRIP_LIBRARY || path.join(os.homedir(), 'Library/Application Support/gphotos-sidecar/library.json');
export const RELAY = process.env.TRIP_RELAY || 'http://127.0.0.1:47833/relay', THREAD = path.join(PROJECTS, 'relay-thread.txt'); // not .json: gromedit/project.py reads every .json there
export const BRIDGE = process.env.TRIP_BRIDGE || 'https://127.0.0.1:8001'; // the chat itself, to see if the thread waits for an answer
