import React from 'react';
import { useEvent } from 'react-use-event-hook';

/**
 * Edge/Chromium can drop or delay the `change` event of a file input when the
 * native picker covers the browser window, and silently ignores reselecting
 * the same file. Keep the input mounted off-screen, listen to both `change`
 * and `input`, reset its value before opening, and poll `files` as a fallback.
 */
export const useFilePicker = (onFile: (file: File) => void, accept = '.json,application/json') => {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const pollRef = React.useRef<number | undefined>(undefined);
    const timeoutRef = React.useRef<number | undefined>(undefined);
    const consumedRef = React.useRef(false);
    const handleFile = useEvent(onFile);

    const stopPolling = React.useCallback(() => {
        if (pollRef.current !== undefined) window.clearInterval(pollRef.current);
        if (timeoutRef.current !== undefined) window.clearTimeout(timeoutRef.current);
        pollRef.current = undefined;
        timeoutRef.current = undefined;
    }, []);

    const consume = React.useCallback(
        (input: HTMLInputElement) => {
            if (consumedRef.current) return;
            const file = input.files?.[0];
            if (!file) return;
            consumedRef.current = true;
            stopPolling();
            // Clear before invoking the handler so a second event or the poll
            // cannot see the same file, and the user can reselect it later.
            input.value = '';
            handleFile(file);
        },
        [handleFile, stopPolling]
    );

    const open = React.useCallback(() => {
        const input = inputRef.current;
        if (!input) return;
        stopPolling();
        consumedRef.current = false;
        input.value = '';
        input.click();
        pollRef.current = window.setInterval(() => {
            if (input.files?.[0]) consume(input);
        }, 250);
        timeoutRef.current = window.setTimeout(stopPolling, 5 * 60 * 1000);
    }, [consume, stopPolling]);

    React.useEffect(() => stopPolling, [stopPolling]);

    return {
        open,
        inputProps: {
            ref: inputRef,
            type: 'file' as const,
            accept,
            style: { position: 'fixed' as const, left: -9999, top: 0, width: 0, height: 0, opacity: 0 },
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => consume(event.target),
            onInput: (event: React.SyntheticEvent<HTMLInputElement>) => consume(event.currentTarget),
        },
    };
};
