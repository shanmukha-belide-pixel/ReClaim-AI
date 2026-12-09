import tailwind from "@tailwindcss/vite";
export default {
  base: process.env.VITE_BASE_PATH || "/",
  plugins: [tailwind()],
};
