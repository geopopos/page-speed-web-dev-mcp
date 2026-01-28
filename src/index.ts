#!/usr/bin/env node
/**
 * MCP Server for Google PageSpeed Insights API.
 *
 * This server provides tools to analyze web page performance using
 * Google's PageSpeed Insights API v5.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import { z } from "zod";
import axios, { AxiosError } from "axios";

// Constants
const API_BASE_URL = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const CHARACTER_LIMIT = 25000;

// Enums
enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json"
}

enum Strategy {
  DESKTOP = "desktop",
  MOBILE = "mobile"
}

enum Category {
  ACCESSIBILITY = "accessibility",
  BEST_PRACTICES = "best-practices",
  PERFORMANCE = "performance",
  SEO = "seo"
}

// Zod schemas
const RunPagespeedInputSchema = z.object({
  url: z.string()
    .url("Must be a valid URL")
    .describe("The URL of the webpage to analyze"),
  categories: z.array(z.nativeEnum(Category))
    .default([Category.PERFORMANCE])
    .describe("Lighthouse categories to run. Options: 'accessibility', 'best-practices', 'performance', 'seo'. Defaults to ['performance']"),
  strategy: z.nativeEnum(Strategy)
    .default(Strategy.DESKTOP)
    .describe("Analysis strategy: 'desktop' or 'mobile'. Defaults to 'desktop'"),
  locale: z.string()
    .optional()
    .describe("Locale for localized results (e.g., 'en', 'es', 'fr')"),
  response_format: z.nativeEnum(ResponseFormat)
    .default(ResponseFormat.MARKDOWN)
    .describe("Output format: 'markdown' for human-readable or 'json' for machine-readable")
}).strict();

type RunPagespeedInput = z.infer<typeof RunPagespeedInputSchema>;

// Type definitions for PageSpeed API response
interface LighthouseAudit {
  id: string;
  title: string;
  description: string;
  score: number | null;
  scoreDisplayMode: string;
  displayValue?: string;
  numericValue?: number;
  numericUnit?: string;
}

interface LighthouseCategory {
  id: string;
  title: string;
  score: number | null;
  auditRefs: Array<{ id: string; weight: number }>;
}

interface LoadingExperienceMetric {
  percentile: number;
  distributions: Array<{
    min: number;
    max?: number;
    proportion: number;
  }>;
  category: string;
}

interface PageSpeedResponse {
  captchaResult: string;
  kind: string;
  id: string;
  loadingExperience?: {
    id: string;
    metrics: Record<string, LoadingExperienceMetric>;
    overall_category: string;
  };
  originLoadingExperience?: {
    id: string;
    metrics: Record<string, LoadingExperienceMetric>;
    overall_category: string;
  };
  lighthouseResult: {
    requestedUrl: string;
    finalUrl: string;
    lighthouseVersion: string;
    userAgent: string;
    fetchTime: string;
    environment: {
      networkUserAgent: string;
      hostUserAgent: string;
      benchmarkIndex: number;
    };
    runWarnings: string[];
    audits: Record<string, LighthouseAudit>;
    categories: Record<string, LighthouseCategory>;
  };
  analysisUTCTimestamp: string;
}

// Shared utility functions
function getApiKey(): string | undefined {
  return process.env.PAGESPEED_API_KEY || process.env.GOOGLE_API_KEY;
}

async function makeApiRequest(params: {
  url: string;
  categories: Category[];
  strategy: Strategy;
  locale?: string;
}): Promise<PageSpeedResponse> {
  const apiKey = getApiKey();

  const queryParams: Record<string, string> = {
    url: params.url,
    strategy: params.strategy
  };

  // Add each category as a separate parameter
  params.categories.forEach(category => {
    queryParams[`category`] = category;
  });

  if (params.locale) {
    queryParams.locale = params.locale;
  }

  if (apiKey) {
    queryParams.key = apiKey;
  }

  // Build URL with multiple category parameters
  const urlParams = new URLSearchParams();
  urlParams.append('url', params.url);
  urlParams.append('strategy', params.strategy);
  params.categories.forEach(category => {
    urlParams.append('category', category);
  });
  if (params.locale) {
    urlParams.append('locale', params.locale);
  }
  if (apiKey) {
    urlParams.append('key', apiKey);
  }

  const response = await axios.get<PageSpeedResponse>(`${API_BASE_URL}?${urlParams.toString()}`, {
    timeout: 120000, // 2 minute timeout - PageSpeed can be slow
    headers: {
      "Accept": "application/json"
    }
  });

  return response.data;
}

function handleApiError(error: unknown): string {
  if (error instanceof AxiosError) {
    if (error.response) {
      const status = error.response.status;
      const data = error.response.data as { error?: { message?: string } };
      const message = data?.error?.message || "Unknown error";

      switch (status) {
        case 400:
          return `Error: Invalid request - ${message}. Please check the URL is valid and accessible.`;
        case 403:
          return "Error: API key invalid or quota exceeded. Check your PAGESPEED_API_KEY or GOOGLE_API_KEY environment variable.";
        case 429:
          return "Error: Rate limit exceeded. Please wait before making more requests or use an API key for higher quotas.";
        case 500:
        case 503:
          return `Error: PageSpeed service temporarily unavailable (${status}). Please try again later.`;
        default:
          return `Error: API request failed with status ${status} - ${message}`;
      }
    } else if (error.code === "ECONNABORTED") {
      return "Error: Request timed out. The page may be too slow to analyze or the service is busy.";
    } else if (error.code === "ENOTFOUND") {
      return "Error: Could not reach Google PageSpeed API. Check your internet connection.";
    }
  }
  return `Error: Unexpected error occurred: ${error instanceof Error ? error.message : String(error)}`;
}

function formatScore(score: number | null): string {
  if (score === null) return "N/A";
  const percentage = Math.round(score * 100);
  if (percentage >= 90) return `${percentage} (Good)`;
  if (percentage >= 50) return `${percentage} (Needs Improvement)`;
  return `${percentage} (Poor)`;
}

function formatCruxCategory(category: string): string {
  switch (category) {
    case "FAST": return "Fast";
    case "AVERAGE": return "Average";
    case "SLOW": return "Slow";
    default: return category;
  }
}

function formatMetricName(metricId: string): string {
  const names: Record<string, string> = {
    "CUMULATIVE_LAYOUT_SHIFT_SCORE": "Cumulative Layout Shift (CLS)",
    "EXPERIMENTAL_TIME_TO_FIRST_BYTE": "Time to First Byte (TTFB)",
    "FIRST_CONTENTFUL_PAINT_MS": "First Contentful Paint (FCP)",
    "FIRST_INPUT_DELAY_MS": "First Input Delay (FID)",
    "INTERACTION_TO_NEXT_PAINT": "Interaction to Next Paint (INP)",
    "LARGEST_CONTENTFUL_PAINT_MS": "Largest Contentful Paint (LCP)"
  };
  return names[metricId] || metricId;
}

function formatMarkdownResponse(data: PageSpeedResponse): string {
  const lines: string[] = [];
  const lr = data.lighthouseResult;

  lines.push(`# PageSpeed Insights Report`);
  lines.push("");
  lines.push(`**URL**: ${lr.finalUrl}`);
  lines.push(`**Strategy**: ${lr.environment.hostUserAgent.includes("Mobile") ? "Mobile" : "Desktop"}`);
  lines.push(`**Analyzed**: ${new Date(data.analysisUTCTimestamp).toLocaleString()}`);
  lines.push("");

  // Category Scores
  lines.push("## Category Scores");
  lines.push("");
  for (const [categoryId, category] of Object.entries(lr.categories)) {
    lines.push(`- **${category.title}**: ${formatScore(category.score)}`);
  }
  lines.push("");

  // Core Web Vitals from Field Data (if available)
  if (data.loadingExperience?.metrics) {
    lines.push("## Field Data (Real User Metrics)");
    lines.push("");
    lines.push(`**Overall**: ${formatCruxCategory(data.loadingExperience.overall_category)}`);
    lines.push("");
    for (const [metricId, metric] of Object.entries(data.loadingExperience.metrics)) {
      const value = metricId.includes("LAYOUT_SHIFT")
        ? (metric.percentile / 100).toFixed(2)
        : `${metric.percentile}ms`;
      lines.push(`- **${formatMetricName(metricId)}**: ${value} (${formatCruxCategory(metric.category)})`);
    }
    lines.push("");
  }

  // Key Lab Metrics
  const keyAudits = [
    "first-contentful-paint",
    "largest-contentful-paint",
    "total-blocking-time",
    "cumulative-layout-shift",
    "speed-index",
    "interactive"
  ];

  lines.push("## Lab Data (Performance Metrics)");
  lines.push("");
  for (const auditId of keyAudits) {
    const audit = lr.audits[auditId];
    if (audit && audit.displayValue) {
      lines.push(`- **${audit.title}**: ${audit.displayValue}`);
    }
  }
  lines.push("");

  // Opportunities (if performance category exists)
  if (lr.categories.performance) {
    const opportunities = lr.categories.performance.auditRefs
      .filter(ref => {
        const audit = lr.audits[ref.id];
        return audit && audit.score !== null && audit.score < 1 && audit.scoreDisplayMode === "numeric";
      })
      .map(ref => lr.audits[ref.id])
      .filter(audit => audit.numericValue && audit.numericValue > 0)
      .sort((a, b) => (b.numericValue || 0) - (a.numericValue || 0))
      .slice(0, 5);

    if (opportunities.length > 0) {
      lines.push("## Top Opportunities");
      lines.push("");
      for (const audit of opportunities) {
        const savings = audit.displayValue || "";
        lines.push(`- **${audit.title}**: ${savings}`);
        lines.push(`  - ${audit.description.split('[Learn more]')[0].trim()}`);
      }
      lines.push("");
    }
  }

  // Diagnostics
  const diagnostics = Object.values(lr.audits)
    .filter(audit =>
      audit.score !== null &&
      audit.score < 1 &&
      audit.scoreDisplayMode === "binary"
    )
    .slice(0, 5);

  if (diagnostics.length > 0) {
    lines.push("## Diagnostics");
    lines.push("");
    for (const audit of diagnostics) {
      lines.push(`- **${audit.title}**`);
    }
    lines.push("");
  }

  // Warnings
  if (lr.runWarnings && lr.runWarnings.length > 0) {
    lines.push("## Warnings");
    lines.push("");
    for (const warning of lr.runWarnings) {
      lines.push(`- ${warning}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

function formatJsonResponse(data: PageSpeedResponse): Record<string, unknown> {
  const lr = data.lighthouseResult;

  // Extract category scores
  const categoryScores: Record<string, number | null> = {};
  for (const [categoryId, category] of Object.entries(lr.categories)) {
    categoryScores[categoryId] = category.score !== null ? Math.round(category.score * 100) : null;
  }

  // Extract key metrics
  const keyMetrics: Record<string, { value: number | string; displayValue: string }> = {};
  const metricAudits = [
    "first-contentful-paint",
    "largest-contentful-paint",
    "total-blocking-time",
    "cumulative-layout-shift",
    "speed-index",
    "interactive"
  ];

  for (const auditId of metricAudits) {
    const audit = lr.audits[auditId];
    if (audit) {
      keyMetrics[auditId] = {
        value: audit.numericValue || 0,
        displayValue: audit.displayValue || ""
      };
    }
  }

  // Extract field data if available
  let fieldData: object | null = null;
  if (data.loadingExperience?.metrics) {
    const metrics: Record<string, object> = {};
    for (const [metricId, metric] of Object.entries(data.loadingExperience.metrics)) {
      metrics[metricId] = {
        percentile: metric.percentile,
        category: metric.category
      };
    }
    fieldData = {
      overall_category: data.loadingExperience.overall_category,
      metrics
    };
  }

  // Extract opportunities
  const opportunities = lr.categories.performance?.auditRefs
    .filter(ref => {
      const audit = lr.audits[ref.id];
      return audit && audit.score !== null && audit.score < 1 && audit.numericValue && audit.numericValue > 0;
    })
    .map(ref => {
      const audit = lr.audits[ref.id];
      return {
        id: audit.id,
        title: audit.title,
        savings: audit.displayValue || "",
        numericValue: audit.numericValue
      };
    })
    .sort((a, b) => (b.numericValue || 0) - (a.numericValue || 0))
    .slice(0, 10) || [];

  return {
    url: lr.finalUrl,
    requestedUrl: lr.requestedUrl,
    fetchTime: data.analysisUTCTimestamp,
    lighthouseVersion: lr.lighthouseVersion,
    categoryScores,
    labMetrics: keyMetrics,
    fieldData,
    opportunities,
    warnings: lr.runWarnings || []
  };
}

// Create MCP server instance
const server = new McpServer({
  name: "pagespeed-mcp-server",
  version: "1.0.0"
});

// Register tools
server.registerTool(
  "pagespeed_analyze",
  {
    title: "Analyze Page Speed",
    description: `Analyze a webpage's performance using Google PageSpeed Insights API.

This tool runs Lighthouse audits on the specified URL and returns performance metrics,
Core Web Vitals, and optimization opportunities. It can analyze pages for desktop or
mobile devices and check multiple categories.

Args:
  - url (string, required): The URL of the webpage to analyze (must be publicly accessible)
  - categories (array, optional): Lighthouse categories to audit. Options: 'accessibility', 'best-practices', 'performance', 'seo'. Default: ['performance']
  - strategy (string, optional): Device type for analysis - 'desktop' or 'mobile'. Default: 'desktop'
  - locale (string, optional): Locale for localized results (e.g., 'en', 'es', 'fr')
  - response_format (string, optional): Output format - 'markdown' or 'json'. Default: 'markdown'

Returns:
  For markdown format: Human-readable report with category scores, metrics, and opportunities

  For JSON format: Structured data with schema:
  {
    "url": string,                    // Final URL after redirects
    "requestedUrl": string,           // Original requested URL
    "fetchTime": string,              // ISO timestamp of analysis
    "lighthouseVersion": string,      // Lighthouse version used
    "categoryScores": {               // Scores 0-100 for each category
      "performance": number | null,
      "accessibility": number | null,
      "best-practices": number | null,
      "seo": number | null
    },
    "labMetrics": {                   // Lab performance metrics
      "first-contentful-paint": { "value": number, "displayValue": string },
      "largest-contentful-paint": { "value": number, "displayValue": string },
      ...
    },
    "fieldData": {                    // Real user metrics (if available)
      "overall_category": string,
      "metrics": { ... }
    } | null,
    "opportunities": [                // Performance improvement opportunities
      { "id": string, "title": string, "savings": string }
    ],
    "warnings": string[]              // Any warnings from the analysis
  }

Examples:
  - Analyze performance: { "url": "https://example.com" }
  - Mobile analysis: { "url": "https://example.com", "strategy": "mobile" }
  - Full audit: { "url": "https://example.com", "categories": ["performance", "accessibility", "seo", "best-practices"] }
  - Get JSON data: { "url": "https://example.com", "response_format": "json" }

Notes:
  - Analysis can take 30-60 seconds depending on page complexity
  - Field data (real user metrics) is only available for pages in Chrome User Experience Report
  - Set PAGESPEED_API_KEY or GOOGLE_API_KEY environment variable for higher rate limits
  - Without an API key, you're limited to ~25 requests per day`,
    inputSchema: RunPagespeedInputSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true
    }
  },
  async (params: RunPagespeedInput) => {
    try {
      const data = await makeApiRequest({
        url: params.url,
        categories: params.categories,
        strategy: params.strategy,
        locale: params.locale
      });

      let textContent: string;
      let structuredOutput: Record<string, unknown>;

      if (params.response_format === ResponseFormat.MARKDOWN) {
        textContent = formatMarkdownResponse(data);
        structuredOutput = formatJsonResponse(data);
      } else {
        structuredOutput = formatJsonResponse(data);
        textContent = JSON.stringify(structuredOutput, null, 2);
      }

      // Check character limit
      if (textContent.length > CHARACTER_LIMIT) {
        textContent = textContent.slice(0, CHARACTER_LIMIT) +
          "\n\n[Response truncated due to size. Use JSON format for complete data.]";
      }

      return {
        content: [{ type: "text", text: textContent }],
        structuredContent: structuredOutput
      };
    } catch (error) {
      return {
        content: [{
          type: "text",
          text: handleApiError(error)
        }]
      };
    }
  }
);

// Main function for stdio transport
async function runStdio() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("PageSpeed MCP server running via stdio");
}

// Main function for HTTP transport
async function runHTTP() {
  const app = express();
  app.use(express.json());

  app.post('/mcp', async (req, res) => {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });
    res.on('close', () => transport.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', server: 'pagespeed-mcp-server' });
  });

  const port = parseInt(process.env.PORT || '3000');
  app.listen(port, () => {
    console.error(`PageSpeed MCP server running on http://localhost:${port}/mcp`);
  });
}

// Choose transport based on environment
const transport = process.env.TRANSPORT || 'stdio';
if (transport === 'http') {
  runHTTP().catch(error => {
    console.error("Server error:", error);
    process.exit(1);
  });
} else {
  runStdio().catch(error => {
    console.error("Server error:", error);
    process.exit(1);
  });
}
