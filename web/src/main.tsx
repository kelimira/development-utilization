import '@elastio/pursuit-ui/tokens.css';
import '@elastio/pursuit-ui/styles.css';
import './styles.css';
import './views.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const root = document.getElementById('root');
if (root) createRoot(root).render(<StrictMode><App /></StrictMode>);
