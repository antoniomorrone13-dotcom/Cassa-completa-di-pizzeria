import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
});

createRoot(document.getElementById('root')!).render(
  <App />
);
