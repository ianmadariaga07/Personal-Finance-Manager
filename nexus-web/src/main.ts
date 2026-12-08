import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { inject } from '@vercel/analytics';
import {isDevMode} from '@angular/core';

//ANALITICAS DE VERCEL
inject({
  mode: isDevMode() ? 'development' : 'production'
});

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
