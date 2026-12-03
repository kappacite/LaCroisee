// Starter UI. Not part of the typechecked set (needs DOM lib).
import '@webgames/sdk/theme.css';
import { connect } from '@webgames/sdk/client';

const client = connect();
const app = document.getElementById('app')!;
app.textContent = "Ricochet";
// Render your game: client.onView((v, me) => { ... }); send moves with client.act('name', payload).
client.onView((v) => console.log('view', v));
