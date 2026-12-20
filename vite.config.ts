import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  appType: "mpa",
  plugins: [react()],
  build: {
    rollupOptions: {
      input: [
        page("index.html"),
        page("section-planner/index.html"),
        page("course-selection/index.html"),
        page("tuition-calculator/index.html"),
        page("404.html"),
      ],
    },
  },
  test: { environment: "jsdom", globals: true, include: ["{src,scripts}/**/*.test.{ts,tsx,js,mjs}"] },
});
