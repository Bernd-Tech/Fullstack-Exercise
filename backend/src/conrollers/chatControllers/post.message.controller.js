import { v4 as uuidv4 } from "uuid";
import streamAiResponse from "../../config/anthropicai/anthropic.ai.js";
import { insertNewChatMessage } from "../../repositories/messages.repository.js";
import { insertNewChatSession } from "../../repositories/sessions.repository.js";
import { getConversationTranscript } from "../../repositories/messages.repository.js";

//Have to validate and sanitize post req before passing to controller -> With zod library?
const postMessageController = async (req, res) => {
  res.writeHead(200, {
    "Content-type": "text/event-stream",
    Connection: "keep-alive",
    "Cache-control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  const streamResponse = (event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    console.log("Received message in controller: ", req.body, req.isNewSession);
    streamResponse("loadingStage", { stage: "Receiving your input..." });
    // To Do's: validate + sanitize message content
    const {
      content,
      clientMessageId,
      clientAiResponseId,
      role,
      currentSessionId,
      createdAt,
    } = req.body;
    const userId = req.user.id;
    const { isNewSession } = req;
    const title = "I will succeed in conquering this error!";
    // IDs written to the DB are always server-generated; the client-supplied
    // clientMessageId / clientAiResponseId are only used to correlate the
    // reconciliation events back to the optimistic entries in the Redux store.
    const serverUserMessageId = uuidv4();
    const serverAiResponseId = uuidv4();

    let tokenUsage;
    let completedAiResponse;
    let unixTimestamp;

    if (!content) {
      streamResponse("error", { message: "Invalid request." });
      return res.end();
    }

    if (isNewSession) {
      await insertNewChatSession(currentSessionId, userId, title);
      streamResponse("startNewSession", currentSessionId);
    }

    await insertNewChatMessage(
      role,
      userId,
      currentSessionId,
      serverUserMessageId,
      content,
      createdAt,
    );
    streamResponse("userMessagePersisted", {
      clientMessageId,
      serverMessageId: serverUserMessageId,
    });

    //Most recent messages in reversed order sot that llm receives them in correct chronological order
    const conversationTranscript = (
      await getConversationTranscript(currentSessionId, userId)
    ).reverse();
    console.log("recent messages for ai response: ", conversationTranscript);

    streamResponse("loadingStage", { stage: "Thinking..." });

    const aiResponse = await streamAiResponse(conversationTranscript, streamResponse);
    console.log("aiResponse object: ", aiResponse);

    if (!aiResponse) {
      streamResponse("error", { message: "AI response unsuccessfull" });
      return res.end();
    }

    tokenUsage = aiResponse.usage.input_tokens + aiResponse.usage.output_tokens;
    completedAiResponse = aiResponse.content[0].text;
    unixTimestamp = Date.now();

    await insertNewChatMessage(
      aiResponse.role,
      userId,
      currentSessionId,
      serverAiResponseId,
      completedAiResponse,
      unixTimestamp,
      aiResponse.model,
      tokenUsage,
    );
    console.log("ai response inserted in db");

    streamResponse("done", {
      clientMessageId,
      serverMessageId: serverUserMessageId,
      clientAiResponseId,
      serverAiResponseId,
      timestamp: unixTimestamp,
    });
  } catch (error) {
    console.log("chat/messages route error: ", error);
    streamResponse("error", { message: error.message });
  } finally {
    res.end();
  }
};

export default postMessageController;
