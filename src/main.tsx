import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import SeasonWrapped from './components/SeasonWrapped';
import './app.css';
import './journal-cover.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <SeasonWrapped />
  </React.StrictMode>,
);
