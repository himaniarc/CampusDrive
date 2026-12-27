import { createApp } from './app';
import { env } from './config/env';

const app = createApp();

app.listen(env.PORT, '0.0.0.0', () => {
  console.log(
    `[CampusDrive API] Running on port ${env.PORT} (${env.NODE_ENV})`
  );
  console.log(`[CampusDrive API] Health endpoint: /health`);
});
