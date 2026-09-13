use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

static EXPORT_SEQUENCE: AtomicU64 = AtomicU64::new(0);

pub(crate) fn read_bounded(reader: impl Read, maximum_bytes: u64) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    // 中文注释：读取时再次限制字节数，防止文件在 metadata 检查后增长并绕过导入上限。
    reader
        .take(maximum_bytes.saturating_add(1))
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > maximum_bytes {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "文本文件超过导入大小上限，请拆分后导入",
        ));
    }
    Ok(bytes)
}

pub(crate) fn write_file_atomically(path: &Path, content: &[u8]) -> io::Result<()> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    for _ in 0..32 {
        let sequence = EXPORT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let temporary =
            path.with_file_name(format!(".{name}.tmp-{}-{sequence}", std::process::id()));
        // 中文注释：每次导出独占临时文件；create_new 禁止覆盖并发写入或跟随已有符号链接。
        let mut file: File = match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
        {
            Ok(file) => file,
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        };
        let result = (|| {
            file.write_all(content)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&temporary, path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        return result;
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "无法创建独立的导出临时文件",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Barrier};

    fn test_directory() -> std::path::PathBuf {
        let sequence = EXPORT_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        let directory =
            std::env::temp_dir().join(format!("shicai-file-io-{}-{sequence}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        directory
    }

    #[test]
    fn bounded_read_rejects_growth_and_accepts_exact_limit() {
        assert_eq!(read_bounded(io::Cursor::new(b"1234"), 4).unwrap(), b"1234");
        let error = read_bounded(io::repeat(b'x').take(1_000_000), 4)
            .err()
            .expect("oversized input must fail");
        assert_eq!(error.kind(), io::ErrorKind::InvalidData);
        assert_eq!(read_bounded(io::empty(), 0).unwrap(), b"");
    }

    #[test]
    fn concurrent_exports_keep_complete_files_and_all_succeed() {
        let directory = test_directory();
        let path = directory.join("export.txt");
        let barrier = Arc::new(Barrier::new(8));
        let tasks: Vec<_> = (0..8)
            .map(|index| {
                let path = path.clone();
                let barrier = Arc::clone(&barrier);
                std::thread::spawn(move || {
                    let content = vec![b'a' + index; 1_024 * 1_024];
                    barrier.wait();
                    write_file_atomically(&path, &content)
                })
            })
            .collect();
        let results: Vec<_> = tasks.into_iter().map(|task| task.join().unwrap()).collect();
        let content = fs::read(&path).unwrap();
        fs::remove_dir_all(&directory).unwrap();
        assert!(
            results.iter().all(Result::is_ok),
            "concurrent exports failed: {results:?}"
        );
        assert_eq!(content.len(), 1_024 * 1_024);
        assert!(content.iter().all(|byte| *byte == content[0]));
    }

    #[cfg(unix)]
    #[test]
    fn export_does_not_overwrite_a_preexisting_temporary_symlink() {
        let directory = test_directory();
        let path = directory.join("export.txt");
        let sentinel = directory.join("unrelated.txt");
        fs::write(&sentinel, b"original").unwrap();
        let old_temporary = directory.join(format!(".export.txt.tmp-{}", std::process::id()));
        std::os::unix::fs::symlink(&sentinel, &old_temporary).unwrap();
        write_file_atomically(&path, b"replacement").unwrap();
        let preserved = fs::read(&sentinel).unwrap();
        let exported = fs::read(&path).unwrap();
        let regular_file = fs::symlink_metadata(&path).unwrap().file_type().is_file();
        fs::remove_dir_all(&directory).unwrap();
        assert_eq!(preserved, b"original");
        assert_eq!(exported, b"replacement");
        assert!(regular_file);
    }
}