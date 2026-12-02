// env.js must be the first import: ES modules run imports in order,
// so .env is loaded before app.js (and every service) is evaluated.
import env from "./config/env.js";
import app from "./app.js";

app.listen(env.port, () => {
    console.log(`Server is running on port ${env.port}`);
});
