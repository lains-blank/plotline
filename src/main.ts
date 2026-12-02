import 'mathlive';
import { App } from './app';
import { configureMathLive } from './mathfield';

configureMathLive();
const app = new App();
(window as any).__plotline = app;
