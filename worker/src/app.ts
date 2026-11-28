import { createApp } from "./lib/create-app";
import { verifySignature } from "./middlewares/verify-signature";
import { postReview } from "./routes/review.index";

const app = createApp();

app.get("/health", (c) => c.json({ ok: true }));
app.post("/review", verifySignature, postReview);

export default app;
