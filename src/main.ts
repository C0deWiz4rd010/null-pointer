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
if (import.meta.env.DEV) (window as unknown as { __np: NullPointerApp }).__np = app; // dev-only debug hook
Promise.resolve(app.mount()).catch((err: unknown) => {
  console.error('NULL_POINTER failed to start', err);
  root.textContent = 'FATAL: failed to start NULL_POINTER. See console.';
});
