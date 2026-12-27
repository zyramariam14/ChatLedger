import { app } from './app.js';
import { migrate } from './migrate.js';

const port = process.env.PORT || 3000;
await migrate();
app.listen(port, '127.0.0.1', () => console.log(`ChatLedger on http://localhost:${port}`));
