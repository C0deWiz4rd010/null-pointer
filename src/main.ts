import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/b612-mono/latin-400.css';
import './styles.css';
import { NullPointerApp } from './ui/NullPointerApp';

const root = document.querySelector<HTMLDivElement>('#app');

if (!root) {
  throw new Error('Missing #app root');
}

const app = new NullPointerApp(root);
// For the browser tests only: the game that players get has no such door (see playwright.config.ts).
if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
  void Promise.all([import('./game/data/relics'), import('./game/data/events'), import('./game/cards/CardLibrary')])
    .then((data) => Object.assign(window, { __np: app, __npData: Object.assign({}, ...data) }));
}
Promise.resolve(app.mount()).catch((err: unknown) => {
  console.error('NULL_POINTER failed to start', err);
  root.textContent = 'FATAL: failed to start NULL_POINTER. See console.';
});
