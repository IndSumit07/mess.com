import { create } from "zustand";
import { persist } from "zustand/middleware";
export const useUI = create(
  persist(
    (set) => ({
      theme: "dark",
      board: "Forest",
      pieces: "Sculpted",
      animate: true,
      sounds: true,
      liveEngine: "browser",
      orientation: "Automatic",
      collapsed: false,
      change: (patch) => set(patch),
    }),
    {
      name: "chessscope-ui",
      version: 1,
      migrate: (state) => ({
        ...state,
        pieces: state.pieces === "Type" ? "Type" : "Sculpted",
      }),
    },
  ),
);
