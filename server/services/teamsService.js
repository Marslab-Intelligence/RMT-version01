import axios from 'axios';
import dotenv from 'dotenv';
dotenv.config();

/**
 * Microsoft Teams Notification Service
 * Supports incoming webhooks, Power Automate Workflows, and Adaptive Cards.
 */
export async function sendTeamsNotification(webhookUrl, message, details = {}) {
  const targetUrl = webhookUrl || process.env.MS_TEAMS_WEBHOOK_URL;

  if (!targetUrl) {
    console.log(`💬 [TEAMS SIMULATION] Message: ${message}`);
    return { success: true, simulated: true, message: 'Simulated Teams notification dispatched' };
  }

  // Adaptive Card payload format for Microsoft Teams Workflows / Connectors
  const adaptiveCardPayload = {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          msteams: { width: 'Full' },
          body: [
            {
              type: 'Container',
              style: 'emphasis',
              items: [
                {
                  type: 'ColumnSet',
                  columns: [
                    {
                      type: 'Column',
                      width: 'auto',
                      items: [
                        {
                          type: 'Image',
                          url: 'https://img.icons8.com/fluency/96/microsoft-teams-2019.png',
                          size: 'Small'
                        }
                      ]
                    },
                    {
                      type: 'Column',
                      width: 'stretch',
                      items: [
                        {
                          type: 'TextBlock',
                          text: details.title || 'MarsLab RMT — Renewal Alert',
                          weight: 'Bolder',
                          size: 'Medium',
                          color: 'Accent'
                        },
                        {
                          type: 'TextBlock',
                          text: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
                          size: 'Small',
                          isSubtle: true,
                          spacing: 'None'
                        }
                      ]
                    }
                  ]
                }
              ]
            },
            {
              type: 'TextBlock',
              text: message,
              wrap: true,
              spacing: 'Medium'
            },
            ...(details.facts && details.facts.length > 0
              ? [
                  {
                    type: 'FactSet',
                    spacing: 'Medium',
                    facts: details.facts.map((f) => ({ title: f.title, value: String(f.value) }))
                  }
                ]
              : [])
          ],
          actions: details.link
            ? [
                {
                  type: 'Action.OpenUrl',
                  title: details.linkTitle || 'Open in Renewal System',
                  url: details.link
                }
              ]
            : []
        }
      }
    ]
  };

  // Legacy Office 365 Connector fallback payload
  const legacyMessageCardPayload = {
    '@type': 'MessageCard',
    '@context': 'https://schema.org/extensions',
    themeColor: '6264A7',
    summary: details.title || 'MarsLab RMT Renewal Alert',
    sections: [
      {
        activityTitle: details.title || 'MarsLab RMT — Renewal Alert',
        activitySubtitle: new Date().toLocaleString('en-IN'),
        text: message,
        facts: details.facts
          ? details.facts.map((f) => ({ name: f.title, value: String(f.value) }))
          : []
      }
    ],
    potentialAction: details.link
      ? [
          {
            '@type': 'OpenUri',
            name: details.linkTitle || 'View Renewal',
            targets: [{ os: 'default', uri: details.link }]
          }
        ]
      : []
  };

  try {
    // Attempt Adaptive Card first
    const response = await axios.post(targetUrl, adaptiveCardPayload, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 10000
    });
    console.log(`✅ Microsoft Teams notification sent successfully to ${targetUrl.slice(0, 45)}...`);
    return { success: true, status: response.status, data: response.data };
  } catch (err) {
    // Fallback to legacy MessageCard if adaptive card is rejected by older connector
    try {
      console.warn(`⚠️ Adaptive card dispatch returned error (${err.message}). Trying MessageCard format...`);
      const fallbackRes = await axios.post(targetUrl, legacyMessageCardPayload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 10000
      });
      return { success: true, status: fallbackRes.status, data: fallbackRes.data };
    } catch (fallbackErr) {
      console.error('❌ Microsoft Teams webhook notification failed:', fallbackErr.message);
      return {
        success: false,
        error: fallbackErr.response?.data || fallbackErr.message,
        status: fallbackErr.response?.status || 500
      };
    }
  }
}
