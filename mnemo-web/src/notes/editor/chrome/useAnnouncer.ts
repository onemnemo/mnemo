import { useCallback, useState } from 'react';

export function useAnnouncer(): { message: string; announce: (message: string) => void } {
  const [message, setMessage] = useState('');

  const announce = useCallback((next: string) => {
    // A trailing space makes a repeated message a new string. Screen readers then speak it again.
    setMessage((prev) => (prev === next ? `${next} ` : next));
  }, []);

  return { message, announce };
}
