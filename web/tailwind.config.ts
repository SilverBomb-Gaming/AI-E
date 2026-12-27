import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "var(--color-ink)",
        mist: "var(--color-mist)",
        sand: "var(--color-sand)",
        coral: "var(--color-coral)",
        ember: "var(--color-ember)",
        ocean: "var(--color-ocean)",
        slate: "var(--color-slate)",
      },
      boxShadow: {
        float: "var(--shadow-float)",
      },
      backgroundImage: {
        mesh: "none",
      },
    },
  },
  plugins: [],
};

export default config;