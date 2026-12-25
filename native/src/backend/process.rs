//! The backend as a child process, ended together with everything it started.

use std::fs::File;
use std::io;
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

use crate::config::LaunchConfig;

pub const HOST: &str = "127.0.0.1";

pub struct Launch<'a> {
    pub config: &'a LaunchConfig,
    pub base: &'a Path,
    pub port: u16,
    pub token: &'a str,
    pub data: &'a Path,
    pub log: &'a Path,
}

pub struct Process {
    child: Child,
    #[cfg(windows)]
    _job: job::Job,
}

impl Process {
    pub fn start(launch: &Launch) -> io::Result<Self> {
        let config = launch.config;
        let folder = launch.base.join(&config.dir);
        if !folder.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                format!("no folder {}", folder.display()),
            ));
        }
        // A bare name is searched in PATH, a path starts from the base folder.
        let mut command = if config.program.contains(['/', '\\']) {
            Command::new(launch.base.join(&config.program))
        } else {
            Command::new(&config.program)
        };
        let log = File::create(launch.log)?;
        command
            .args(config.args.iter().map(|arg| launch.fill(arg)))
            .current_dir(folder)
            .env("APIFORGE_PORT", launch.port.to_string())
            .env("APIFORGE_TOKEN", launch.token)
            .env("APIFORGE_DATA_DIR", launch.data)
            // The backend ends when this program closes the pipe, also after a crash.
            .env("APIFORGE_WATCH_STDIN", "1")
            .env("PYTHONUTF8", "1")
            .env("PYTHONUNBUFFERED", "1")
            .stdin(Stdio::piped())
            .stdout(log.try_clone()?)
            .stderr(log);
        Self::spawn(command, &config.program)
    }

    fn spawn(mut command: Command, program: &str) -> io::Result<Self> {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt as _;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt as _;
            command.process_group(0);
        }
        #[cfg(windows)]
        let job = job::Job::new()?;
        #[cfg_attr(not(windows), expect(unused_mut))]
        let mut child = command
            .spawn()
            .map_err(|error| io::Error::new(error.kind(), format!("{program}: {error}")))?;
        #[cfg(windows)]
        if let Err(error) = job.add(&child) {
            let _ = child.kill();
            return Err(error);
        }
        Ok(Self {
            child,
            #[cfg(windows)]
            _job: job,
        })
    }

    pub fn exited(&mut self) -> Option<ExitStatus> {
        self.child.try_wait().ok().flatten()
    }

    /// Asks the backend to finish and gives it time. The rest is ended on drop.
    pub fn finish(&mut self, limit: Duration) {
        drop(self.child.stdin.take());
        let deadline = Instant::now() + limit;
        while self.exited().is_none() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        #[cfg(windows)]
        self._job.end();
        #[cfg(unix)]
        // SAFETY: the group was created for this child and holds only its processes.
        unsafe {
            libc::kill(-(self.child.id() as i32), libc::SIGKILL);
        }
        let _ = self.child.wait();
    }
}

impl Launch<'_> {
    fn fill(&self, argument: &str) -> String {
        argument
            .replace("{host}", HOST)
            .replace("{port}", &self.port.to_string())
            .replace("{data}", &self.data.display().to_string())
    }
}

#[cfg(windows)]
mod job {
    //! A job object ends the whole process tree, even if the app itself crashes:
    //! `uv` and `npm` start the real server as their own child.

    use std::io;
    use std::os::windows::io::{AsRawHandle as _, FromRawHandle as _, OwnedHandle};
    use std::process::Child;

    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject, TerminateJobObject,
    };

    pub struct Job(OwnedHandle);

    impl Job {
        pub fn new() -> io::Result<Self> {
            // SAFETY: both arguments are optional; the result is checked before use.
            let handle = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            // SAFETY: the handle is valid and has no other owner.
            let job = Self(unsafe { OwnedHandle::from_raw_handle(handle) });
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            // SAFETY: the pointer and the size describe `limits`, which outlives the call.
            let done = unsafe {
                SetInformationJobObject(
                    job.0.as_raw_handle(),
                    JobObjectExtendedLimitInformation,
                    (&raw const limits).cast(),
                    size_of_val(&limits) as u32,
                )
            };
            check(done)?;
            Ok(job)
        }

        pub fn add(&self, child: &Child) -> io::Result<()> {
            // SAFETY: both handles are open for the duration of the call.
            check(unsafe {
                AssignProcessToJobObject(self.0.as_raw_handle(), child.as_raw_handle())
            })
        }

        pub fn end(&self) {
            // SAFETY: the job handle is open.
            unsafe { TerminateJobObject(self.0.as_raw_handle(), 1) };
        }
    }

    fn check(done: i32) -> io::Result<()> {
        if done == 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(())
        }
    }
}
