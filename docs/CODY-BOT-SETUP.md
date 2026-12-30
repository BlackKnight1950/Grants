# Connect the help assistant to your Cody AI bot

The assistant in the lower right can answer through **Cody AI** (getcody.ai). Cody keeps the bot's instructions and
knowledge. The app sends only the question (up to 2,000 characters, after Social Security-style numbers are removed)
and shows Cody's reply. No award data, amounts or names are sent.

## 1. Make the bot answer from facts only (in Cody)

1. In Cody, create a bot (or open the one you want to use).
2. Run `node scripts/cody-knowledge.js` on any computer with Node (or use the two files already in this folder).
   It writes `cody-bot-instructions.txt` and `cody-bot-knowledge.txt`.
3. Paste the text of `cody-bot-instructions.txt` into the bot's **Instructions**.
4. Add to the bot's **knowledge base** (Documents):
   * `cody-bot-knowledge.txt`
   * the SOP, *CCH Grants Command Center: Standard Operating Procedure and Question Guide* (download it from the
     Claude document as Word or PDF). Its Question Bank (section 19) holds the answers people are most likely to ask for.
5. In the bot's settings, choose the strictest option for answering only from documents, if Cody offers one.
   Test it in Cody with a question the documents cannot answer. It should say it does not have it.

Update the documents in Cody whenever the screens or rules change.

## 2. Give the app the key and the bot (on Render only)

Render > your service > Environment. Add these, then save and let it redeploy:

| Name | Value |
| --- | --- |
| `CHAT_PROVIDER` | `cody` |
| `CHAT_API_KEY` | your Cody API key (from your Cody account, API settings) |
| `CHAT_BOT_ID` | the ID of the bot from step 1 (in Cody, in the bot's settings or its address) |

Never put the key or the bot ID in the repository, in the app, in a document or in chat. If a key was ever pasted
into a chat or an email, delete it in Cody and create a new one.

## 3. Check it

Sign in as a Grants Admin. Open the assistant, click the gear, then **Test the connection**. It opens one Cody conversation
(no question is sent, so it uses no message credits) and tells you in plain words if the key or the bot ID is wrong.

## Good to know

* Each signed-in person gets their own Cody conversation, kept for up to two hours of use. Cody also stores these
  conversations in your Cody account. Treat that account like any other system that holds what staff type.
* Cody's own plan and credits apply. Out of credits shows as "Cody says the account cannot answer" in the gear panel.
* The daily limit per person still applies (`CHAT_DAILY_LIMIT`, default 50).
* Confirm with County IT and Legal that Cody is approved before staff use it for County work.
