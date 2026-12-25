import { Argument, Command } from "commander";
import { generateBash } from "../completions/bash";
import { generateZsh } from "../completions/zsh";
import { generateFish } from "../completions/fish";
import { generatePowershell } from "../completions/powershell";
import { SUPPORTED_SHELLS, type SupportedShell } from "../completions/spec";

export function makeCompletionCommand(): Command {
  return new Command("completion")
    .description("Generate shell completion script (bash, zsh, fish, powershell)")
    .addArgument(new Argument("<shell>", "Shell to generate completions for").choices([...SUPPORTED_SHELLS]))
    .addHelpText(
      "after",
      `
Examples:
  $ eval "$(tl completion bash)"                          # bash, current shell
  $ tl completion bash >> ~/.bashrc                       # bash, persistent
  $ mkdir -p ~/.zsh/completions && tl completion zsh > ~/.zsh/completions/_tl
  $ mkdir -p ~/.config/fish/completions && tl completion fish > ~/.config/fish/completions/tl.fish
  PS> tl completion powershell | Out-String | Invoke-Expression   # PowerShell; add to $PROFILE to persist
`,
    )
    .action((shell: SupportedShell) => {
      switch (shell) {
        case "bash":
          process.stdout.write(generateBash());
          return;
        case "zsh":
          process.stdout.write(generateZsh());
          return;
        case "fish":
          process.stdout.write(generateFish());
          return;
        case "powershell":
          process.stdout.write(generatePowershell());
          return;
        default: {
          const _exhaustive: never = shell;
          throw new Error(`Unhandled shell: ${String(_exhaustive)}`);
        }
      }
    });
}
