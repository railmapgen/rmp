import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { DEFAULT_FONTS, TextFont } from '../../util/fonts';

interface FontsState {
    /**
     * List of text font presets that are used in the map.
     * When added, the followings will try to load the font for the preset (if available).
     *   1. useFonts hook
     *   2. loadFonts in download (image rendering)
     */
    fonts: TextFont[];
}

const initialState: FontsState = {
    // Register default Chinese/English shared fonts on startup before node-specific fonts are discovered.
    fonts: [...DEFAULT_FONTS],
};

const fontSlice = createSlice({
    name: 'fonts',
    initialState,
    reducers: {
        loadFont: (state, action: PayloadAction<TextFont>) => {
            state.fonts = [...new Set(state.fonts).add(action.payload)];
        },
        loadFonts: (state, action: PayloadAction<TextFont[]>) => {
            const fonts = new Set(state.fonts);
            for (const fontName of action.payload) {
                fonts.add(fontName);
            }
            state.fonts = [...fonts];
        },
    },
});

export const { loadFont, loadFonts } = fontSlice.actions;
export default fontSlice.reducer;
