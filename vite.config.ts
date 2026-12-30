import { defineConfig } from "vite";
export default defineConfig({
	base: "./",
	build: {
		rolldownOptions: {
			output: {
				codeSplitting: {
					groups: [
						{ name: "mediabunny", test: /node_modules[\\/]mediabunny[\\/]/ },
					],
				},
			},
		},
	},
});
