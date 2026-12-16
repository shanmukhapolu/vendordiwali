function doPost(event) {
  try {
    const input = JSON.parse(event.postData.contents || '{}')
    const configuredToken = PropertiesService.getScriptProperties().getProperty('CARMEL_EMAIL_TOKEN')
    if (!configuredToken || input.token !== configuredToken) return json({ ok: false, error: 'unauthorized' })
    if (typeof input.to !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.to)) return json({ ok: false, error: 'invalid-recipient' })
    if (typeof input.subject !== 'string' || !input.subject.trim() || input.subject.length > 180) return json({ ok: false, error: 'invalid-subject' })
    if (typeof input.body !== 'string' || !input.body.trim() || input.body.length > 12000) return json({ ok: false, error: 'invalid-body' })
    if (typeof input.deliveryId !== 'string' || !/^[A-Za-z0-9:_-]{1,180}$/.test(input.deliveryId)) return json({ ok: false, error: 'invalid-delivery-id' })

    const lock = LockService.getScriptLock()
    lock.waitLock(10000)
    try {
      const properties = PropertiesService.getScriptProperties()
      const key = `delivery:${input.deliveryId}`
      if (properties.getProperty(key)) return json({ ok: true, duplicate: true })
      GmailApp.sendEmail(input.to, input.subject, input.body)
      const now = Date.now()
      properties.setProperty(key, String(now))
      for (const [propertyKey, createdAt] of Object.entries(properties.getProperties())) {
        if (propertyKey.startsWith('delivery:') && now - Number(createdAt) > 90 * 24 * 60 * 60 * 1000) properties.deleteProperty(propertyKey)
      }
      return json({ ok: true, duplicate: false })
    } finally {
      lock.releaseLock()
    }
  } catch (error) {
    return json({ ok: false, error: 'delivery-failed' })
  }
}

function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON)
}
