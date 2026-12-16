# Public chat: contact capture and returning-customer memory

## What changes
- Visitors can start chatting without a form.
- The assistant asks for a name and one contact method (phone or email) naturally in the conversation.
- A public-chat conversation remains available even before the visitor identifies themselves.
- An opportunity is created only after the customer has a non-placeholder name and at least one phone/email contact method.
- Contact matching is scoped to the current business. A returning visitor who supplies the same phone or email is linked to the existing customer record.
- The context RPC then retrieves recent messages from that customer's web conversations, so the assistant can continue with prior context.
- The browser keeps the same chat session in localStorage and restores the transcript after refresh/revisit on that browser.

## Apply and deploy
1. Review and run `supabase/migrations/20261216_public_chat_contact_memory.sql` in the Supabase SQL Editor.
2. Deploy the updated Edge Function:
   `supabase functions deploy public-lead --no-verify-jwt`
3. Deploy the frontend build.
4. Test with a new browser session and a test customer. Do not use a real customer's contact details for test data.

## Suggested test
1. Open `/c/<business-slug>` in a private window and send a product question.
2. The assistant should answer and ask for the visitor's name.
3. Reply with a name. It should ask for either phone or email.
4. Reply with a test phone or email. Verify that:
   - the customer has the supplied name and contact;
   - an opportunity is created and attached to the conversation;
   - the opportunity is no longer assigned to `Visitante web`.
5. Refresh the same page. The chat transcript should return.
6. Open a new private session and send the same test phone or email. Verify that the new conversation links to the existing customer and the assistant can use the previous conversation context.

## Identity safeguards and limits
- Name alone is not enough to merge customer records; phone or email is required.
- Matching never crosses business boundaries.
- If the supplied phone and email point to two different customer records, the system does not merge them automatically and asks the visitor to confirm which contact method to use.
- A name plus a valid phone or email is required before creating a new opportunity. Anonymous conversations remain in the inbox but are not promoted to qualified opportunities.
- Contact extraction is rule-based. It handles explicit phrases (for example, "me llamo Ana"), email addresses, phone numbers, and short replies when the assistant has just asked for a name. It is not semantic AI and may need refinement for unusual phrasings.
- Returning visitors on another device/browser must provide the same phone or email again so the system can match them.
