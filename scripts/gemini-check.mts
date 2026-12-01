import { geminiClassifier } from '../packages/server/src/classifier-gemini.js';
import { guard } from '../packages/core/src/index.js';
const c = geminiClassifier();
const cases = ["Sounds great, count me in!", "Can you do 15k? My usual rate is 15,000 for a reel.", "Not interested, thanks.", "Please unsubscribe me.", "Happy to, but I need 3 months exclusivity."];
for (const t of cases) {
  const raw = await c.classify({ cleanedBody: t, lastEmail: 'Invitation at INR 12,000', offeredFee: 12000, brief: 'one reel' });
  const g = guard(raw, t);
  console.log(JSON.stringify(t), '->', g.c ? `${g.c.intent} fee=${g.c.fee_inr} commits=${g.c.commits_to_fee} terms=${g.c.out_of_brief_terms}` : g.note);
}
