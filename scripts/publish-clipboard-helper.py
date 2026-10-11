#!/usr/bin/env python3
"""Publish/recover helper artifacts. The caller holds the output .build.lock."""
import json
import os
import pathlib
import re
import shutil
import signal
import sys
import tempfile
from contextlib import contextmanager

APP = 'ShicaiClipboardHelper.app'
JOURNAL = 'transaction.json'


def exists(path):
    try:
        path.lstat()
        return True
    except FileNotFoundError:
        return False


def discard(path):
    if path.is_dir() and not path.is_symlink():
        shutil.rmtree(path)
    elif exists(path):
        path.unlink()


def artifact_names(archive):
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,230}\.zip', archive):
        raise ValueError('Invalid helper archive filename')
    return [APP, archive, 'notary-result.json', 'update-manifest.template.json', 'release-metadata.json']


def save_journal(backup, journal):
    # Rename a flushed journal before moving artifacts or declaring the transaction committed.
    temporary = backup / '.journal.tmp'
    with temporary.open('w') as stream:
        json.dump(journal, stream)
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temporary, backup / JOURNAL)


def load_journal(backup):
    path = backup / JOURNAL
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 32768:
        raise ValueError('Missing or invalid transaction journal')
    journal = json.loads(path.read_text())
    names = journal.get('names')
    previous = journal.get('previous')
    staging = journal.get('stagingDirectory')
    if (type(journal.get('protocolVersion')) is not int or journal['protocolVersion'] != 1
        or not isinstance(names, list) or len(names) != 5 or names != artifact_names(names[1])
        or not isinstance(previous, list) or any(name not in names for name in previous) or len(set(previous)) != len(previous)
        or journal.get('phase') not in ['prepared', 'committed', 'rolledBack']
        or not isinstance(staging, str) or not re.fullmatch(r'\.release\.[A-Za-z0-9._-]+', staging)):
        raise ValueError('Invalid transaction journal')
    allowed = set(names + [JOURNAL, '.journal.tmp'])
    if any(item.name not in allowed for item in backup.iterdir()):
        raise ValueError('Unrecognized files in transaction backup')
    return journal


@contextmanager
def recovery_signals():
    # A second ordinary signal must not interrupt rollback. SIGKILL remains recoverable on retry.
    previous = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGINT, signal.SIGTERM})
    try:
        yield
    finally:
        signal.pthread_sigmask(signal.SIG_SETMASK, previous)


def recover_transaction(output, backup):
    with recovery_signals():
        journal = load_journal(backup)
        names, previous = journal['names'], journal['previous']
        if journal['phase'] == 'prepared':
            # Use disk state, not a post-rename in-memory counter: a signal can land between them.
            # Metadata is restored last, after its app/archive are available again.
            for name in names:
                target, saved = output / name, backup / name
                if name in previous:
                    if exists(saved):
                        discard(target)
                        os.replace(saved, target)
                    elif not exists(target):
                        raise ValueError('Cannot restore previous artifact: ' + name)
                else:
                    discard(target)
            journal['phase'] = 'rolledBack'
            save_journal(backup, journal)
        # Keep the terminal journal until all backup files are removed. If cleanup is killed,
        # the next run knows whether it must preserve the committed new release or the old one.
        for item in backup.iterdir():
            if item.name != JOURNAL:
                discard(item)
        staging = output / journal['stagingDirectory']
        if staging.is_symlink():
            raise ValueError('Unexpected staging symlink; transaction retained')
        discard(staging)
        (backup / JOURNAL).unlink()
        backup.rmdir()


def recover_output(output):
    backups = list(output.glob('.previous.*'))
    if len(backups) > 1:
        raise ValueError('Multiple unfinished helper transactions; preserve and inspect: ' + str(output))
    for backup in backups:
        if backup.is_symlink() or not backup.is_dir():
            raise ValueError('Unrecognized helper backup: ' + str(backup))
        # A kill between journal deletion and rmdir can leave an empty terminal directory.
        entries = list(backup.iterdir())
        if not entries:
            backup.rmdir()
            continue
        # No artifacts move before the first journal rename. An interrupted initial write
        # may leave only its regular temporary file; this state has nothing to restore.
        if len(entries) == 1 and entries[0].name == '.journal.tmp' and not entries[0].is_symlink() and entries[0].is_file():
            entries[0].unlink()
            backup.rmdir()
            continue
        try:
            recover_transaction(output, backup)
        except (Exception, KeyboardInterrupt) as error:
            raise ValueError('Helper transaction retained at ' + str(backup) + ': ' + str(error)) from error


def publish(staging, output, archive):
    names = artifact_names(archive)
    if not staging.is_dir() or staging.is_symlink() or staging.parent.resolve() != output.resolve() or not re.fullmatch(r'\.release\.[A-Za-z0-9._-]+', staging.name):
        raise ValueError('Staging must be a managed directory inside the helper output')
    recover_output(output)
    for name in names:
        path = staging / name
        if name == 'notary-result.json' and not exists(path):
            continue
        if path.is_symlink() or (not path.is_dir() if name == APP else not path.is_file()):
            raise ValueError('Missing or invalid staged artifact: ' + name)
    backup = pathlib.Path(tempfile.mkdtemp(prefix='.previous.', dir=output))
    journal = {'protocolVersion': 1, 'names': names, 'previous': [name for name in names if exists(output / name)],
               'stagingDirectory': staging.name, 'phase': 'prepared'}
    save_journal(backup, journal)
    try:
        for name in journal['previous']:
            os.replace(output / name, backup / name)
        for name in names:
            if exists(staging / name):
                os.replace(staging / name, output / name)
        journal['phase'] = 'committed'
        save_journal(backup, journal)
    except BaseException:
        # Re-read the durable commit marker, including signals immediately after its rename.
        recover_transaction(output, backup)
        raise
    recover_transaction(output, backup)


def interrupted(signum, _frame):
    raise InterruptedError('Helper publication interrupted by signal ' + str(signum))


def main():
    signal.signal(signal.SIGTERM, interrupted)
    signal.signal(signal.SIGINT, interrupted)
    arguments = sys.argv[1:]
    if len(arguments) == 2 and arguments[0] == 'recover':
        recover_output(pathlib.Path(arguments[1]))
    elif len(arguments) == 4 and arguments[0] == 'publish':
        publish(pathlib.Path(arguments[1]), pathlib.Path(arguments[2]), arguments[3])
    else:
        raise ValueError('Usage: publish-clipboard-helper.py recover OUTPUT | publish STAGING OUTPUT ARCHIVE_NAME')


if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt) as error:
        print(str(error) or 'Helper publication interrupted', file=sys.stderr)
        sys.exit(1)