import { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { SoundIcon, PauseIcon } from "../ui/icons";

export const MessageBubble = ({ message, role = "user", timestamp }) => {
  const { user } = useAuth();
  const [audioTrack, setAudioTrack] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const time = new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  const handleSpeak = async () => {
    console.log("Calling handleSpeak", performance.now())
    try {
      if (!audioTrack) {
        setIsLoading(true);
        console.log("Set isLoading", performance.now())
        const response = await fetch("http://localhost:3001/api/chat/speak", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${user.access_token}`,
          },
          body: JSON.stringify({ text: message }),
        });

        if (!response.ok) throw new Error("Failed to generate speech");
        
        // Convert response to blob and play it
        const audioBlob = await response.blob();
        const audioUrl = URL.createObjectURL(audioBlob);
        const audio = new Audio(audioUrl);

        setAudioTrack(audio);

        setIsLoading(false);
        audio.play();
        setIsPlaying(true);
        audio.onended = () => setIsPlaying(false);
        console.log("audio", audio);
      } 
      else if (audioTrack && audioTrack.paused) {
        audioTrack.play();
        setIsPlaying(true);
      }
    } catch (error) {
      console.error("Speech error:", error);
      alert(error);
    }
  };

  const pauseAudioTrack = () => {
    audioTrack.pause();
    setIsPlaying(false);
  }

  console.log("audioTrack", audioTrack);

  return (
    <div
      className={`flex ${
        role === "user" ? "justify-end" : "justify-start"
      } mb-8`}
    >
      <div
        className={`flex items-start max-w-[70%] ${
          role === "user" ? "flex-row-reverse" : "flex-row"
        }`}
      >
        {/* Message Content */}
        {message && (
          <div
            className={`flex flex-col rounded-2xl px-4 py-3 shadow-sm ${
              role === "user"
                ? "bg-(--color-dark) text-white rounded-tr-none"
                : "glass-effect text-(--color-off-white) rounded-tl-none"
            }`}
          >
            {/* whitespace-pre-wrap -> preserves entered white space (tabs,space, line breaks) */}
            <p className="leading-relaxed whitespace-pre-wrap">
              {message}
              {/* {isStreaming && (
              <span className="inline-block w-2 h-4 ml-1 bg-current animate-pulse" />
            )} */}
            </p>

            <div className="flex gap-1 text-xs mt-1 self-end">
              {role === "assistant" && message && (
                <div className="flex items-end w-fit hover:cursor-pointer">
                  {isPlaying ? (
                    <div title="Pause">
                      <PauseIcon onClick={pauseAudioTrack} size={4} />
                    </div>
                  ) : (
                    <div className={isLoading ? "animate-pulse" : ""} title="Voice response" disabled={isLoading}>
                      <SoundIcon
                        onClick={handleSpeak}
                        disabled={isLoading}
                        size={4}
                      />
                    </div>
                  )}
                </div>
              )}
              {/* Timestamp */}
              {timestamp && (
                <div
                  className={
                    "text-xs mt-1 self-end text-(--color-off-white) opacity-80"
                  }
                >
                  {time}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
