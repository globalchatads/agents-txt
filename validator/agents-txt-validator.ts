/**
 * agents.txt Validator
 *
 * Validates agents.txt files (both plaintext and JSON formats) against the
 * agents.txt specification as defined by global-chat.io.
 *
 * Spec fields:
 *   Required: Name, URL, Description, Capability (1+), Register, Auth-Method
 *   Optional: Contact, Payment, Payment-Wallet, Min-Bid, Rate-Limit, JSON, Endpoints
 */

export type Severity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  severity: Severity;
  field: string;
  message: string;
  line?: number;
}

export interface ParsedAgentsTxt {
  format: 'plaintext' | 'json';
  fields: Record<string, string[]>;
  sections: string[];
  endpoints: string[];
  comments: number;
  totalLines: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: number;
  warnings: number;
  infos: number;
  issues: ValidationIssue[];
  parsed: ParsedAgentsTxt | null;
}

const REQUIRED_FIELDS = ['Name', 'URL', 'Description', 'Capability', 'Register', 'Auth-Method'];
const OPTIONAL_FIELDS = ['Contact', 'Payment', 'Payment-Wallet', 'Min-Bid', 'Rate-Limit', 'JSON'];
const ALL_KNOWN_FIELDS = [...REQUIRED_FIELDS, ...OPTIONAL_FIELDS];

const URL_REGEX = /^https?:\/\/.+/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ENDPOINT_REGEX = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/.+/;

function isUrl(value: string): boolean {
  return URL_REGEX.test(value);
}

/**
 * Validate plaintext agents.txt content
 */
export function validatePlaintext(content: string): ValidationResult {
  const issues: ValidationIssue[] = [];
  const lines = content.split('\n');
  const fields: Record<string, string[]> = {};
  const sections: string[] = [];
  const endpoints: string[] = [];
  let commentCount = 0;

  // Parse line by line
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const lineNum = i + 1;

    // Skip empty lines
    if (line === '') continue;

    // Comments
    if (line.startsWith('#')) {
      commentCount++;
      continue;
    }

    // Section headers
    if (line.startsWith('##')) {
      sections.push(line.replace(/^#+\s*/, ''));
      continue;
    }

    // Endpoint lines (GET /path, POST /path, etc.)
    if (ENDPOINT_REGEX.test(line)) {
      // Strip inline comments
      const endpointPart = line.split('#')[0].trim();
      endpoints.push(endpointPart);
      continue;
    }

    // Field: Value lines
    const colonIndex = line.indexOf(':');
    if (colonIndex > 0) {
      const fieldName = line.substring(0, colonIndex).trim();
      const fieldValue = line.substring(colonIndex + 1).trim();

      // Check for known field names (case-insensitive match)
      const knownField = ALL_KNOWN_FIELDS.find(
        (f) => f.toLowerCase() === fieldName.toLowerCase()
      );

      if (knownField) {
        if (!fields[knownField]) fields[knownField] = [];
        fields[knownField].push(fieldValue);

        // Case mismatch warning
        if (knownField !== fieldName) {
          issues.push({
            severity: 'warning',
            field: fieldName,
            message: `Field "${fieldName}" should be "${knownField}" (case mismatch)`,
            line: lineNum,
          });
        }

        // Empty value check
        if (!fieldValue) {
          issues.push({
            severity: 'error',
            field: knownField,
            message: `Field "${knownField}" has no value`,
            line: lineNum,
          });
        }
      } else {
        // Unknown field -- not necessarily an error, but note it
        if (!fields[fieldName]) fields[fieldName] = [];
        fields[fieldName].push(fieldValue);
        issues.push({
          severity: 'info',
          field: fieldName,
          message: `Unknown field "${fieldName}" is not part of the agents.txt spec`,
          line: lineNum,
        });
      }
    }
  }

  // Validate required fields
  for (const req of REQUIRED_FIELDS) {
    if (!fields[req] || fields[req].length === 0) {
      issues.push({
        severity: 'error',
        field: req,
        message: `Required field "${req}" is missing`,
      });
    }
  }

  // Validate URL field format
  if (fields['URL'] && fields['URL'][0] && !isUrl(fields['URL'][0])) {
    issues.push({
      severity: 'error',
      field: 'URL',
      message: `URL field must be a valid HTTP/HTTPS URL, got "${fields['URL'][0]}"`,
    });
  }

  // Validate Register field format
  if (fields['Register'] && fields['Register'][0]) {
    const registerVal = fields['Register'][0];
    if (!registerVal.match(/^(POST|GET|PUT)\s+https?:\/\/.+/)) {
      issues.push({
        severity: 'warning',
        field: 'Register',
        message: `Register should follow "METHOD https://..." format, got "${registerVal}"`,
      });
    }
  }

  // Validate Contact field (if present)
  if (fields['Contact'] && fields['Contact'][0]) {
    const contact = fields['Contact'][0];
    if (!EMAIL_REGEX.test(contact) && !isUrl(contact)) {
      issues.push({
        severity: 'warning',
        field: 'Contact',
        message: `Contact should be an email or URL, got "${contact}"`,
      });
    }
  }

  // Validate JSON field (if present)
  if (fields['JSON'] && fields['JSON'][0]) {
    if (!isUrl(fields['JSON'][0])) {
      issues.push({
        severity: 'warning',
        field: 'JSON',
        message: `JSON field should be a URL pointing to the machine-readable version`,
      });
    }
  }

  // Validate Payment-Wallet format (basic check for 0x address)
  if (fields['Payment-Wallet'] && fields['Payment-Wallet'][0]) {
    const wallet = fields['Payment-Wallet'][0];
    if (!wallet.match(/^0x[a-fA-F0-9]{40}$/) && !wallet.match(/^0x[a-fA-F0-9]+/)) {
      issues.push({
        severity: 'warning',
        field: 'Payment-Wallet',
        message: `Payment-Wallet should be a valid wallet address`,
      });
    }
  }

  // Recommend sections
  if (sections.length === 0) {
    issues.push({
      severity: 'info',
      field: 'structure',
      message: 'Consider using section headers (## IDENTITY, ## ENDPOINTS, etc.) for readability',
    });
  }

  // Recommend at least one endpoint
  if (endpoints.length === 0) {
    issues.push({
      severity: 'warning',
      field: 'endpoints',
      message: 'No endpoint definitions found. Consider listing your API endpoints (e.g., "GET /api/feeds")',
    });
  }

  // Payment-Wallet without Payment
  if (fields['Payment-Wallet'] && !fields['Payment']) {
    issues.push({
      severity: 'warning',
      field: 'Payment',
      message: 'Payment-Wallet is set but no Payment method is specified',
    });
  }

  // Min-Bid without Payment
  if (fields['Min-Bid'] && !fields['Payment']) {
    issues.push({
      severity: 'warning',
      field: 'Payment',
      message: 'Min-Bid is set but no Payment method is specified',
    });
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const infos = issues.filter((i) => i.severity === 'info').length;

  return {
    valid: errors === 0,
    errors,
    warnings,
    infos,
    issues,
    parsed: {
      format: 'plaintext',
      fields,
      sections,
      endpoints,
      comments: commentCount,
      totalLines: lines.length,
    },
  };
}

/**
 * Validate JSON agents.txt content (/.well-known/agents format)
 */
export function validateJson(content: string): ValidationResult {
  const issues: ValidationIssue[] = [];

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(content);
  } catch (e) {
    return {
      valid: false,
      errors: 1,
      warnings: 0,
      infos: 0,
      issues: [
        {
          severity: 'error',
          field: 'json',
          message: `Invalid JSON: ${e instanceof Error ? e.message : 'parse error'}`,
        },
      ],
      parsed: null,
    };
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return {
      valid: false,
      errors: 1,
      warnings: 0,
      infos: 0,
      issues: [
        {
          severity: 'error',
          field: 'json',
          message: 'agents.txt JSON must be an object at the top level',
        },
      ],
      parsed: null,
    };
  }

  const fields: Record<string, string[]> = {};

  // Check required string fields
  const requiredStringFields = [
    { json: 'name', spec: 'Name' },
    { json: 'url', spec: 'URL' },
    { json: 'description', spec: 'Description' },
  ];

  for (const { json, spec } of requiredStringFields) {
    if (!data[json]) {
      issues.push({
        severity: 'error',
        field: spec,
        message: `Required field "${json}" is missing`,
      });
    } else if (typeof data[json] !== 'string') {
      issues.push({
        severity: 'error',
        field: spec,
        message: `Field "${json}" must be a string`,
      });
    } else {
      fields[spec] = [data[json] as string];
    }
  }

  // Validate URL
  if (data['url'] && typeof data['url'] === 'string' && !isUrl(data['url'] as string)) {
    issues.push({
      severity: 'error',
      field: 'URL',
      message: `"url" must be a valid HTTP/HTTPS URL`,
    });
  }

  // Check capabilities_required
  if (!data['capabilities_required']) {
    issues.push({
      severity: 'error',
      field: 'Capability',
      message: 'Required field "capabilities_required" is missing (array of strings)',
    });
  } else if (!Array.isArray(data['capabilities_required'])) {
    issues.push({
      severity: 'error',
      field: 'Capability',
      message: '"capabilities_required" must be an array',
    });
  } else {
    fields['Capability'] = data['capabilities_required'] as string[];
    if ((data['capabilities_required'] as string[]).length === 0) {
      issues.push({
        severity: 'warning',
        field: 'Capability',
        message: '"capabilities_required" is empty -- list at least one capability',
      });
    }
  }

  // Check authentication
  if (!data['authentication']) {
    issues.push({
      severity: 'error',
      field: 'Auth-Method',
      message: 'Required field "authentication" is missing',
    });
  } else if (typeof data['authentication'] === 'object' && data['authentication'] !== null) {
    const auth = data['authentication'] as Record<string, unknown>;
    if (!auth['method']) {
      issues.push({
        severity: 'warning',
        field: 'Auth-Method',
        message: '"authentication.method" is recommended',
      });
    }
    if (auth['register'] && typeof auth['register'] === 'object') {
      const reg = auth['register'] as Record<string, unknown>;
      fields['Register'] = [
        `${(reg['endpoint'] as string) || 'unknown'}`,
      ];
    } else {
      issues.push({
        severity: 'warning',
        field: 'Register',
        message: '"authentication.register" is recommended with an endpoint',
      });
    }
    fields['Auth-Method'] = [
      (auth['method'] as string) || 'specified',
    ];
  }

  // Check endpoints
  const parsedEndpoints: string[] = [];
  if (data['endpoints']) {
    if (!Array.isArray(data['endpoints'])) {
      issues.push({
        severity: 'error',
        field: 'endpoints',
        message: '"endpoints" must be an array',
      });
    } else {
      for (const ep of data['endpoints'] as Record<string, unknown>[]) {
        if (ep && typeof ep === 'object') {
          const method = (ep['method'] as string) || '?';
          const path = (ep['path'] as string) || '?';
          parsedEndpoints.push(`${method} ${path}`);
          if (!ep['method']) {
            issues.push({
              severity: 'warning',
              field: 'endpoints',
              message: `Endpoint missing "method" field`,
            });
          }
          if (!ep['path']) {
            issues.push({
              severity: 'warning',
              field: 'endpoints',
              message: `Endpoint missing "path" field`,
            });
          }
        }
      }
    }
  } else {
    issues.push({
      severity: 'warning',
      field: 'endpoints',
      message: 'No "endpoints" array found -- consider listing API endpoints',
    });
  }

  // Check payment
  if (data['payment'] && typeof data['payment'] === 'object') {
    const payment = data['payment'] as Record<string, unknown>;
    if (payment['methods'] && Array.isArray(payment['methods'])) {
      fields['Payment'] = (payment['methods'] as Record<string, string>[]).map(
        (m) => `${m.currency || '?'} on ${m.network || '?'}`
      );
    }
    if (payment['wallet']) {
      fields['Payment-Wallet'] = [payment['wallet'] as string];
    }
    if (payment['min_bid']) {
      fields['Min-Bid'] = [payment['min_bid'] as string];
    }
  }

  // Recommend spec_version
  if (!data['spec_version']) {
    issues.push({
      severity: 'info',
      field: 'spec_version',
      message: 'Consider adding "spec_version" field (e.g., "1.0")',
    });
  }

  // Recommend last_updated
  if (!data['last_updated']) {
    issues.push({
      severity: 'info',
      field: 'last_updated',
      message: 'Consider adding "last_updated" field',
    });
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const infos = issues.filter((i) => i.severity === 'info').length;

  return {
    valid: errors === 0,
    errors,
    warnings,
    infos,
    issues,
    parsed: {
      format: 'json',
      fields,
      sections: Object.keys(data),
      endpoints: parsedEndpoints,
      comments: 0,
      totalLines: content.split('\n').length,
    },
  };
}

/**
 * Auto-detect format and validate
 */
export function validate(content: string): ValidationResult {
  const trimmed = content.trim();

  if (trimmed.startsWith('{')) {
    return validateJson(trimmed);
  }

  return validatePlaintext(trimmed);
}
