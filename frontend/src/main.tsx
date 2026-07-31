import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { WorkspaceProvider } from './workspace/WorkspaceContext';
import { ThemeProvider } from './theme/ThemeContext';
import { ToastProvider } from './components/ToastContext';
import { SavedViewsProvider } from './savedViews/SavedViewsContext';
import { queryClient } from './queryClient';
import './styles/theme.css';
import './styles/ui.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <WorkspaceProvider>
            <QueryClientProvider client={queryClient}>
              <ToastProvider>
                <SavedViewsProvider>
                  <App />
                </SavedViewsProvider>
              </ToastProvider>
            </QueryClientProvider>
          </WorkspaceProvider>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  </React.StrictMode>,
);
