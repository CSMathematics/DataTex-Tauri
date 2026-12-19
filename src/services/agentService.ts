export interface Agent {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  avatar?: string;
  isBuiltIn?: boolean;
}

// Built-in Agents Imports
import latexExpertConfig from "../assets/agents/latex_expert/config.json";
import latexExpertPrompt from "../assets/agents/latex_expert/prompt.md?raw";
import preambleExpertConfig from "../assets/agents/preamble_expert/config.json";
import preambleExpertPrompt from "../assets/agents/preamble_expert/prompt.md?raw";
import librarianConfig from "../assets/agents/librarian/config.json";
import librarianPrompt from "../assets/agents/librarian/prompt.md?raw";

export const getBuiltInAgents = (): Agent[] => {
  return [
    {
      ...latexExpertConfig,
      systemPrompt: latexExpertPrompt,
    },
    {
      ...preambleExpertConfig,
      systemPrompt: preambleExpertPrompt,
    },
    {
      ...librarianConfig,
      systemPrompt: librarianPrompt,
    },
  ];
};
