import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import { chatApi } from "./chatApi";

const initialState = {
  currentSessionId: null,
  messages: [],
  loadingStage: "",
  error: null,
};

export const sendMessage = createAsyncThunk(
  "chat/sendMessage",
  async (
    { content, messageId, aiResponseId, createdAt, currentSessionId },
    { getState, rejectWithValue, dispatch }
  ) => {
    console.log("content passed to sendMessage: ", content);

    const state = await getState();
    const loggedUser = state.auth.user;
    const token = loggedUser.access_token;
    let newSessionId = null;
    // const currentSessionId = state.chat.currentSessionId || null;

    const response = await fetch("http://localhost:3001/api/chat/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      // Security rule: Never use user ID from req body for authorization. Malicious user might attempt to get data from different user.
      body: JSON.stringify({
        clientMessageId: messageId,
        clientAiResponseId: aiResponseId,
        role: "user",
        content,
        currentSessionId,
        createdAt,
      }),
    });

    // Have to check response before awaiting data
    if (!response.ok) {
      return rejectWithValue({
        error: "Fetching AI response failed.",
        messageId,
      });
    }

    console.log("Fetched Response: ", response);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      console.log("coded streamed value: ", value)
      buffer += decoder.decode(value, { stream: true });
      console.log("decoded values in buffer: ", buffer)

      const parts = buffer.split("\n\n");
      buffer = parts.pop();

      for (const chunk of parts) {
        let eventName = "message";
        let data = "";

        for (const line of chunk.split("\n")) {
          if (line.startsWith("event:"))
            eventName = line.replace("event:", "").trim();

          if (line.startsWith("data:"))
            data += line.replace("data:", "").trim();
        }

        const parsed = JSON.parse(data);

        switch (eventName) {
          case "startNewSession":
            newSessionId = parsed;
            dispatch(createNewSession(parsed));
            dispatch(chatApi.util.invalidateTags([
              {type: "Sessions", id: "LIST"}
            ]))
            break;

          case "responseToken":
            dispatch(addTokensToStream({ aiResponseId, parsed }));
            break;

          case "loadingStage":
            dispatch(setLoadingStage(parsed.stage));
            break;

          case "userMessagePersisted":
            dispatch(rekeyMessage({
              clientId: parsed.clientMessageId,
              serverId: parsed.serverMessageId,
            }));
            break;

          case "done":
            dispatch(rekeyMessage({
              clientId: parsed.clientAiResponseId,
              serverId: parsed.serverAiResponseId,
            }));
            dispatch(finishMessage({
              aiResponseId: parsed.serverAiResponseId,
              messageId: parsed.serverMessageId,
              timestamp: parsed.timestamp,
            }));
            dispatch(setLoadingStage(""));
            dispatch(chatApi.util.invalidateTags([
              {type: "SessionMessages", id: currentSessionId}
            ]))
            break;

          case "error":
            dispatch(setError(parsed.message));
            dispatch(chatApi.util.invalidateTags([
              {type: "SessionMessages", id: currentSessionId}
            ]))
            break;
        }
      }
    }

    return { newSessionId };
  }
);

export const loadSessionMessages = createAsyncThunk(
  "chat/loadSessionMessages",
  async (sessionId, { getState, rejectWithValue }) => {
    console.log("Loading messages for session: ", sessionId);

    const state = await getState();
    const loggedUser = state.auth.user;
    const token = loggedUser.access_token;

    const response = await fetch(
      `http://localhost:3001/api/chat/sessions/${sessionId}/messages`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (!response.ok) {
      return rejectWithValue({
        error: "Fetching session messages failed.",
      });
    }

    const data = await response.json();
    return data;
  }
);

const chatSlice = createSlice({
  name: "chat",
  initialState,
  reducers: {
    addUserMessage: (state, action) => {
      const newMessage = {
        messageId: action.payload.messageId,
        content: action.payload.content,
        role: "user",
        status: "pending",
        timestamp: action.payload.createdAt,
      };

      state.messages.push(newMessage);
    },
    createNewSession: (state, action) => {
      state.currentSessionId = action.payload;
      console.log("Payload from createNewSession reducer: ", action.payload)
    },
    updateCurrentSessionId: (state, action) => {
      state.currentSessionId = action.payload || null;
    },
    // Creating a placeholder in messages array for ai token stream
    startResponseStream: (state, action) => {
      const newAiResponse = {
        messageId: action.payload.aiResponseId,
        content: "",
        role: "assistant",
        status: "pending",
        error: null,
      };

      state.messages.push(newAiResponse);
    },
    addTokensToStream: (state, action) => {
      const { aiResponseId, parsed } = action.payload;

      const streamPlaceholder = state.messages.find(
        (message) => message.messageId === aiResponseId
      );
      streamPlaceholder.content += parsed;
    },
    finishMessage: (state, action) => {
      const { aiResponseId, messageId, timestamp } = action.payload;
      const aiMsg = state.messages.find(
        (message) => message.messageId === aiResponseId
      );
      if (aiMsg) {
        aiMsg.status = "fulfilled";
        aiMsg.timestamp = timestamp ?? Date.now();
      }

      const userMsg = state.messages.find(
        (message) => message.messageId === messageId
      );
      if (userMsg) userMsg.status = "fulfilled";
    },
    rekeyMessage: (state, action) => {
      const { clientId, serverId } = action.payload;
      const msg = state.messages.find((m) => m.messageId === clientId);
      if (msg) msg.messageId = serverId;
    },
    setLoadingStage: (state, action) => {
      const currentStage = action.payload;
      state.loadingStage = currentStage;
    },
    setError: (state, action) => {
      const currentStage = action.payload;
      state.loadingStage = currentStage;
      state.error = action.payload;
    },
    clearMessages: (state) => {
      state.messages = [];
      state.loadingStage = "";
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(sendMessage.rejected, (state, action) => {
        // renaming destructured messageId to user_request_id
        const {
          error,
          messageId: user_request_id,
          aiResponseId,
        } = action.payload;
        console.log("chat/sendMessage rejected.");

        const failedAiResponse = state.messages.find(
          (message) => message.aiResponseId === aiResponseId
        );
        failedAiResponse.status = "unsuccessfull";
        failedAiResponse.error = error;

        const prevUserRequest = state.messages.find(
          ({ messageId }) => messageId === user_request_id
        );
        prevUserRequest.status = "rejected";
      })
      // .addCase(loadSessionMessages.pending, (state) => {
      //   // state.loadingStage = "loadingSessionMessages";
      //   state.error = null;
      // })
      // .addCase(loadSessionMessages.fulfilled, (state, action) => {
      //   console.log("chat/loadSessionMessages fulfilled: ", action.payload);
      //   const { messages, sessionId } = action.payload
      //    const transformedMessages = messages.map(message => {
      //     const {id, created_at, ...rest} = message;
      //     return {
      //       ...rest,
      //       messageId: id,
      //       timestamp: created_at
      //     }
      // });
      //   console.log("transformed messages with messageId and timestamp: ", transformedMessages)

      //   state.messages = transformedMessages;
      //   state.currentSessionId = sessionId;
      //   state.error = null;
      // })
      // .addCase(loadSessionMessages.rejected, (state, action) => {
      //   console.log("chat/loadSessionMessages rejected: ", action.payload);
      //   state.error = action.payload?.error || "Unknown error";
      // });
  },
});

export const {
  addUserMessage,
  updateCurrentSessionId,
  createNewSession,
  startResponseStream,
  addTokensToStream,
  finishMessage,
  rekeyMessage,
  setLoadingStage,
  setError,
  clearMessages,
} = chatSlice.actions;

export default chatSlice.reducer;
