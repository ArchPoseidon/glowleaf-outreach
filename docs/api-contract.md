# API contract (UI <-> API). Base: /api, JSON. Vite proxies /api -> http://localhost:4000

Statuses: PENDING INVITED REMINDED AWAITING_CONFIRM COUNTERED CLARIFYING CONFIRMED DECLINED NO_RESPONSE ESCALATED
Closing: CONFIRMED DECLINED NO_RESPONSE ESCALATED. Campaign status: VALIDATION_FAILED READY LIVE COMPLETE.
UI buckets: Awaiting = INVITED|REMINDED ; Negotiating = AWAITING_CONFIRM|COUNTERED|CLARIFYING ; Escalated ; Confirmed ; Closed = DECLINED|NO_RESPONSE.

GET  /api/health -> {ok:true}
GET  /api/settings -> {emailMode:'sandbox'|'gmail', clockMode:'demo'|'real', classifier:'stub'|'gemini', gmailConfigured:boolean, geminiConfigured:boolean,
       timing:{reminderMin,noResponseMin,hardDeadlineMin}, clockOffsetMin:number, now:ISO}
PUT  /api/settings {emailMode?, clockMode?} -> same as GET (400 {error} if gmail chosen but not configured)
GET  /api/campaigns -> Campaign[]  where Campaign = {id,name,fileName,status,uploadedAt,launchedAt|null,hardDeadlineAt|null,summarySentAt|null,
       counts:{total,resolved,confirmed,negotiating,awaiting,escalated,declined,noResponse}}
POST /api/campaigns/upload (multipart, field "file") -> {campaignId, valid:boolean, problems:Problem[], managersEmailed:string[], preview?:{invitations:PreviewInvite[], sampleEmail:{subject,body,to}}}
       Problem = {check:'V1'..'V10', sheet?:string, row?:number, message:string, fix:string}
       PreviewInvite = {code,creatorName,creatorEmail,product,standardFee,maxFee,deliverables,postingDeadline,managerEmail}
POST /api/campaigns/import-url {url} -> same body as upload. url must be a Google Sheets link shared as "Anyone with the link can view"; the whole spreadsheet (all tabs) is read as .xlsx. 400 {error, fix} if the link is not Google Sheets, not public, missing or too large.
GET  /api/campaigns/:id/launch-check -> {campaignId,status,invitations,emailMode,sender,overlaps:[{code,creatorName,creatorEmail,otherCampaign,otherCode,otherStatus}],blocked:[{code,creatorName,creatorEmail}]}  (read-only; shown in the launch confirm)
GET  /api/campaigns/:id/export?format=csv|xlsx -> file download of every invitation's final state (no side effects)
GET  /api/escalations?status=open|handled|all -> {open:number, items:[{inviteId,code,campaignId,campaignName,campaignStatus,creatorName,creatorEmail,inviteStatus,offerOnTable,maxFee,term,notes,managerEmail,at,handledAt,handledNote,threadSubject}]}
POST /api/escalations/:inviteId/handled {handled?:boolean=true, note?:string} -> {ok}. Records the manager's outcome only; never changes status, fee or sends email.
GET  /api/campaigns/:id/validation -> same body as upload response (so the page can reload)
POST /api/campaigns/:id/launch -> 200 {ok:true} | 409 {error}
GET  /api/campaigns/:id -> {campaign: Campaign & {elapsedMin:number, windowMin:120}, invitations: InviteRow[], needsDecision: Escalation[], activity: Activity[]}
       InviteRow = {id,code,creatorName,creatorEmail,niche,status,standardFee,maxFee,currentOffer,agreedFee|null,counterUsed,clarifyUsed,reminderUsed,flagged,lastEvent,nextStep,updatedAt}
       Escalation = {inviteId,code,creatorName,term,notes,at}
       Activity = {id,at,text,inviteId|null}
GET  /api/campaigns/:id/state -> (testing API) {campaign, invitations:[{...InviteRow, emails:EmailOut[]}], summaryText|null}
GET  /api/campaigns/:id/summary -> {ready:boolean, text:string|null, sentAt|null}
GET  /api/invitations/:id (uuid) -> {invite: InviteRow & {product,deliverables,postingDeadline,managerEmail,campaignId,campaignName},
       thread: EmailOut[], ladder:{standard,asked:number|null,max,counterUsed,counterLimit:1,currentOffer,agreedFee|null},
       ruleChecks:{ok:boolean,text:string}[], classifierRuns:ClassifierRun[], escalation: Escalation|null}
       EmailOut = {id,direction:'IN'|'OUT',kind,subject,body,from,to,at,status,messageId,flags:string[],blockReason|null}
       ClassifierRun = {id,adapter,at,input:{cleanedBody,rawBody,lastEmail,offeredFee,brief},output:object|null,decision:{event:object,note:string},error|null}
GET  /api/mailbox?folder=all|sent|received|escalations|unmatched&campaignId= -> EmailOut[] (newest first; includes inviteCode|null)
GET  /api/audit?limit=200 -> Activity-like [{id,at,actor,type,campaignId,inviteCode|null,data}]
GET  /api/rules -> {rules:{id:'R1'..,text}[], dnc:{email,reason,at}[]}
GET  /api/events  (SSE) -> `event: change` with data {id:number} whenever AuditEvent table grows. UI refetches on change; fallback poll 5s.

Sandbox-only (403 when emailMode=gmail):
POST /api/sandbox/reply {inviteId:'INV-001'|uuid, campaignId?, body, fromEmail?, subject?, autoReply?:boolean} -> {ok:true, status, emails:EmailOut[]}
POST /api/sandbox/clock/advance {minutes:number} -> {now:ISO, clockOffsetMin}
POST /api/sandbox/tick -> {ok:true}
GET  /api/sandbox/outbox?campaignId= -> EmailOut[] (all OUT emails incl. BLOCKED)
POST /api/sandbox/reset -> {ok:true}
