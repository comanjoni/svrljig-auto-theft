import { defineConfig } from 'vite';
// three and Rapier go into their own chunks so the game code stays small and the libraries cache separately
export default defineConfig({
  base: './',
  // Rapier ships its WebAssembly inlined in JS (about 4.3 MB), so its chunk is large by design
  build: {
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /node_modules[\\/]@dimforge/ },
            { name: 'three', test: /node_modules[\\/]three/ },
          ],
        },
      },
    },
  },
});
