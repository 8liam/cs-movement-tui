// Side-effect module: import first in main.ts, before anything reads settings.
import { FileStorage, installStorage, resolveStoragePath } from './file-storage';

installStorage(new FileStorage(resolveStoragePath()));
