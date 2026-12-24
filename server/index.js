import { createApp } from './src/app.js';

const port = Number(process.env.PORT || 3000);
const app = createApp();
app.listen(port, '0.0.0.0', () => {
  console.log(`Calendar server listening on port ${port}`);
});
