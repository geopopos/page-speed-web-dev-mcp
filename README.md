# PageSpeed MCP Server

MCP server for Google PageSpeed Insights API integration. Analyze web page performance, Core Web Vitals, and get optimization recommendations.

## Features

- **Performance Analysis**: Get Lighthouse performance scores and metrics
- **Core Web Vitals**: View FCP, LCP, TBT, CLS, and more
- **Field Data**: Real user metrics from Chrome User Experience Report (when available)
- **Multiple Categories**: Analyze performance, accessibility, SEO, and best practices
- **Device Strategies**: Test for desktop or mobile devices
- **Optimization Opportunities**: Get actionable recommendations to improve performance

## Installation

```bash
npm install
npm run build
```

## Configuration

### Environment Variables

- `PAGESPEED_API_KEY` or `GOOGLE_API_KEY` (optional): Google API key for higher rate limits
- `TRANSPORT`: Transport type - `stdio` (default) or `http`
- `PORT`: Port for HTTP transport (default: 3000)

### Getting an API Key

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the PageSpeed Insights API
4. Create credentials (API key)
5. Set the `PAGESPEED_API_KEY` environment variable

Without an API key, you're limited to approximately 25 requests per day.

## Usage

### stdio Transport (Local)

```bash
npm start
```

### HTTP Transport (Remote)

```bash
TRANSPORT=http PORT=3000 npm start
```

### Claude Desktop Configuration

Add to your Claude Desktop config (`~/.config/claude/claude_desktop_config.json` on Linux or `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "pagespeed": {
      "command": "node",
      "args": ["/path/to/pagespeed-mcp-server/dist/index.js"],
      "env": {
        "PAGESPEED_API_KEY": "your-api-key-here"
      }
    }
  }
}
```

## Tools

### `pagespeed_analyze`

Analyze a webpage's performance using Google PageSpeed Insights.

**Parameters:**

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `url` | string | Yes | - | URL of the webpage to analyze |
| `categories` | array | No | `["performance"]` | Categories to audit: `accessibility`, `best-practices`, `performance`, `seo` |
| `strategy` | string | No | `"desktop"` | Device type: `desktop` or `mobile` |
| `locale` | string | No | - | Locale for localized results (e.g., `en`, `es`) |
| `response_format` | string | No | `"markdown"` | Output format: `markdown` or `json` |

**Examples:**

```json
// Basic performance analysis
{ "url": "https://example.com" }

// Mobile analysis
{ "url": "https://example.com", "strategy": "mobile" }

// Full audit (all categories)
{
  "url": "https://example.com",
  "categories": ["performance", "accessibility", "seo", "best-practices"]
}

// Get JSON response
{ "url": "https://example.com", "response_format": "json" }
```

## Development

```bash
# Run in development mode with hot reload
npm run dev

# Build
npm run build

# Clean build artifacts
npm run clean
```

## License

MIT
