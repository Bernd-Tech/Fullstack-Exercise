import supabase from "../config/database/supabase.js"

export const insertNewChatMessage = async (role, userId, sessionId, messageId, message, unixTimestamp, model, tokenUsage) => {
    const {error} = await supabase
    .from('chat_messages')
    .insert({
        role: role,
        profile_id: userId,
        id: messageId,
        content: message,
        created_at: new Date(unixTimestamp),
        ai_model: model || null,
        session_id: sessionId,
        token_usage: tokenUsage
    })

    if (error) {
        console.error("Database connection failed: ", error.message)
        // return error instead of res.send/res.status because service functions don't have access to res. controller accesses req and res
        return error;
    }
}

export const getConversationTranscript = async (sessionId, userId) => {
    const {data, error} = await supabase
    .from('chat_messages')
    .select('role, content')
    .eq('profile_id', userId)
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })

    if (error) {
        console.error("Error fetching conversation transcript: ", error);
        throw error;
    }

    return data;
}

export const getSessionMessages = async (sessionId, userId) => {
    const {data, error} = await supabase
    .from('chat_messages')
    .select('role, content, id, created_at')
    .eq('profile_id', userId)
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true })

    if (error) {
        console.error("Error fetching session messages: ", error);
        throw error;
    }
    return data;
}
