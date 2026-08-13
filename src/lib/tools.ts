export type ToolResult = {
    success: boolean;
    message: string;
    data?: unknown;
};

export type ToolDefinition = {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
};

export const TOOL_DEFINITIONS: ToolDefinition[] = [
    {
        name: "open_website",
        description:
            "Open a website in the user's browser. Use this when the user explicitly asks to open a website.",
        parameters: {
            type: "object",
            properties: {
                url: {
                    type: "string",
                    description: "The full website URL to open.",
                },
            },
            required: ["url"],
        },
    },
    {
        name: "web_search",
        description:
            "Search the web for information when the user asks to search or find current information.",
        parameters: {
            type: "object",
            properties: {
                query: {
                    type: "string",
                    description: "The search query.",
                },
            },
            required: ["query"],
        },
    },
    {
        name: "get_time",
        description: "Get the current local time.",
        parameters: {
            type: "object",
            properties: {},
        },
    },
    {
        name: "get_date",
        description: "Get the current date.",
        parameters: {
            type: "object",
            properties: {},
        },
    },
];

export async function executeTool(
    name: string,
    args: Record<string, unknown>
): Promise<ToolResult> {
    switch (name) {
        case "open_website": {
            const url = String(args.url ?? "").trim();

            if (!/^https?:\/\/[^\s]+$/i.test(url)) {
                return {
                    success: false,
                    message: "Only valid HTTP or HTTPS websites can be opened.",
                };
            }

            if (!url) {
                return {
                    success: false,
                    message: "No website URL was provided.",
                };
            }

            return {
                success: true,
                message: `Opening ${url}`,
                data: {
                    action: "open_website",
                    url,
                },
            };
        }

        case "web_search": {
            const query = String(args.query ?? "").trim();

            if (!query) {
                return {
                    success: false,
                    message: "No search query was provided.",
                };
            }

            return {
                success: true,
                message: `Searching the web for "${query}"`,
                data: {
                    action: "web_search",
                    query,
                },
            };
        }

        case "get_time": {
            const now = new Date();

            return {
                success: true,
                message: `The current time is ${now.toLocaleTimeString()}.`,
                data: {
                    time: now.toISOString(),
                },
            };
        }

        case "get_date": {
            const now = new Date();

            return {
                success: true,
                message: `Today is ${now.toLocaleDateString()}.`,
                data: {
                    date: now.toISOString(),
                },
            };
        }

        default:
            return {
                success: false,
                message: `Unknown tool: ${name}`,
            };
    }
}
