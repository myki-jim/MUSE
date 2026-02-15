import React, { useEffect, useMemo, useRef, useState } from 'react';

interface StreamParagraphProps {
  text: string;
  isStreaming: boolean;
  className?: string;
}

const StreamParagraph: React.FC<StreamParagraphProps> = ({ text, isStreaming, className }) => {
  const [merged, setMerged] = useState(false);
  const prevTextRef = useRef('');
  const mergeTimerRef = useRef<number | null>(null);

  const clearMergeTimer = () => {
    if (mergeTimerRef.current) {
      window.clearTimeout(mergeTimerRef.current);
      mergeTimerRef.current = null;
    }
  };

  useEffect(() => {
    const prev = prevTextRef.current;
    const next = text || '';

    if (next !== prev) {
      // New incremental content arrived: keep char mode.
      setMerged(false);
      prevTextRef.current = next;
    }

    clearMergeTimer();
    if (!isStreaming) {
      // Once segment is complete, wait one animation window then merge to plain paragraph.
      mergeTimerRef.current = window.setTimeout(() => {
        setMerged(true);
      }, 700);
    }
  }, [text, isStreaming]);

  useEffect(() => () => clearMergeTimer(), []);

  const chars = useMemo(() => Array.from(text || ''), [text]);

  if (merged && !isStreaming) {
    return <p className={className}>{text}</p>;
  }

  return (
    <p className={className}>
      <span className="_streamWrap">
        {chars.map((ch, idx) => (
          <span
            key={`c-${idx}`}
            className="_fadeIn"
            style={{ animationDelay: `${Math.min((idx / Math.max(chars.length, 1)) * 700, 700)}ms` }}
          >
            {ch === ' ' ? '\u00A0' : ch}
          </span>
        ))}
      </span>
    </p>
  );
};

export default StreamParagraph;
