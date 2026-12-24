import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // gifenc is loaded inside a worker, so the initial dependency scan does not see it.
  optimizeDeps: { include: ["gifenc"] },
});
