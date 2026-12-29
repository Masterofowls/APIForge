"""One request with everything that surrounds it: cookies, network settings, OAuth."""

from pathlib import Path

from sqlalchemy.orm import Session, sessionmaker

from app.engine.cookies import dump_jar, load_jar
from app.engine.executor import ExecutionResult, execute
from app.engine.oauth import TokenCache
from app.engine.spec import RequestSpec
from app.engine.variables import Variables
from app.modules.files.service import file_lookup
from app.modules.network.store import cookie_key, network_settings, read_setting, write_setting


class Sender:
    def __init__(self, session_factory: sessionmaker[Session], files_dir: Path) -> None:
        self._session_factory = session_factory
        self.find_file = file_lookup(session_factory, files_dir)
        self.tokens = TokenCache()
        # Set by the page: only requests to local addresses are sent.
        self.offline = False

    def send(
        self,
        project_id: str,
        spec: RequestSpec,
        variables: Variables,
        data: dict[str, str] | None = None,
    ) -> ExecutionResult:
        key = cookie_key(project_id)
        with self._session_factory() as session:
            network = network_settings(session)
            stored = read_setting(session, key) or []
        jar = load_jar(stored) if spec.options.use_cookies else None
        result = execute(
            spec,
            variables,
            self.find_file,
            data=data,
            jar=jar,
            network=network,
            tokens=self.tokens,
            offline=self.offline,
        )
        if jar is not None and (cookies := dump_jar(jar)) != stored:
            with self._session_factory() as session:
                write_setting(session, key, cookies)
                session.commit()
        return result
