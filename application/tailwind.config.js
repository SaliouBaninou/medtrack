/** @type {import('tailwindcss').Config} */
module.exports = {
  // NOTE: Update this to include the paths to all files that contain Nativewind classes.
  content: [
    "./src/app/**/*.{js,jsx,ts,tsx}",
    "./src/components/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        medtrack: {
          50: "#edf6f2",
          100: "#d2f3e3",
          300: "#b6e6d5",
          500: "#0a776a",
          600: "#096b62",
          700: "#075a51",
          800: "#064840",
          900: "#16312d",
          surface: "#f8faf9",
        },
        success: {
          50: "#e6f7ee",
          500: "#12805c",
        },
      },
    },
  },
  plugins: [],
};
