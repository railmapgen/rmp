import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { DEFAULT_LANGUAGES, TextLanguage } from '../../util/fonts';

interface FontsState {
    /**
     * List of languages that are used in the map.
     * When added, the followings will try to load the font for the language (if available).
     *   1. useFonts hook
     *   2. loadFonts in download (image rendering)
     */
    languages: TextLanguage[];
}

const initialState: FontsState = {
    // Register default Chinese/English shared fonts on startup before node-specific fonts are discovered.
    languages: [...DEFAULT_LANGUAGES],
};

const fontSlice = createSlice({
    name: 'fonts',
    initialState,
    reducers: {
        loadFont: (state, action: PayloadAction<TextLanguage>) => {
            state.languages = [...new Set(state.languages).add(action.payload)];
        },
        loadFonts: (state, action: PayloadAction<TextLanguage[]>) => {
            const fonts = new Set(state.languages);
            for (const fontName of action.payload) {
                fonts.add(fontName);
            }
            state.languages = [...fonts];
        },
    },
});

export const { loadFont, loadFonts } = fontSlice.actions;
export default fontSlice.reducer;
