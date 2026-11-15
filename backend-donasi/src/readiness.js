const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');

// Read-only checks: never create directories, upload files or send emails.
async function inspectUploads(env = process.env) {
  if (!env.UPLOADS_DIR || !path.isAbsolute(env.UPLOADS_DIR)) {
    return { tested: true, accessible: false, error: 'UPLOADS_DIR wajib berupa path absolut.' };
  }
  try {
    const directory = await fs.realpath(env.UPLOADS_DIR);
    if (!(await fs.stat(directory)).isDirectory()) throw new Error('Not a directory');
    await fs.access(directory, constants.R_OK | constants.W_OK | constants.X_OK);
    let railwayVolumeCovered = null;
    if (env.RAILWAY_ENVIRONMENT_ID) {
      railwayVolumeCovered = false;
      if (env.RAILWAY_VOLUME_MOUNT_PATH) {
        const mount = await fs.realpath(env.RAILWAY_VOLUME_MOUNT_PATH);
        const relative = path.relative(mount, directory);
        railwayVolumeCovered = relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
      }
    }
    return { tested: true, accessible: true, railwayVolumeCovered };
  } catch {
    return { tested: true, accessible: false, error: 'Direktori upload tidak tersedia atau tidak dapat diakses untuk baca/tulis.' };
  }
}

function finalizeReadiness(report, strict = false) {
  report.status = report.errors.length ? 'blocked' : report.warnings.length ? 'needs-review' : 'local-checks-passed';
  // Local checks cannot prove domain verification, backups or real delivery.
  report.productionVerified = false;
  report.manualChecks = ['Domain pengirim Resend Verified dan reset password end-to-end', 'Upload foto dan bukti tetap tersedia setelah redeploy', 'Backup database dan uji pemulihan', 'Start/Pre-deploy Railway tanpa db push/reset/seed otomatis', 'Rotasi secret yang pernah terekspos'];
  return report.errors.length > 0 || (strict && report.warnings.length > 0);
}
module.exports = { inspectUploads, finalizeReadiness };
