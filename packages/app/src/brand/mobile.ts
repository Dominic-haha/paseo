import Constants from "expo-constants";

export const isAgentOS = Constants.expoConfig?.extra?.agentOS === true;
export const ink = {
  midnight: "#1D1D1D",
  cloud: "#FAFBF9",
  milk: "#F8F4EE",
  sand: "#EAE1D2",
  moss: "#818A7D",
  body: "#53574F",
  lime: "#BEDA6E",
  tangerine: "#F37434",
} as const;
