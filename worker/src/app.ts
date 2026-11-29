import { createApp } from "./lib/create-app";
import { verifySignature } from "./middlewares/verify-signature";
import { verifyWebhookSignature } from "./middlewares/verify-webhook-signature";
import { postReview } from "./routes/review.index";
import { postWebhook } from "./routes/webhook";

const app = createApp();

app.get("/health", (c) => c.json({ ok: true }));
app.post("/review", verifySignature, postReview);
app.post("/webhook", verifyWebhookSignature, postWebhook);

export default app;
