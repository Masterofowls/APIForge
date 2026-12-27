from app.engine.scripts import ScriptError, run_script

PAYLOAD = {"variables": {}, "data": {}, "request": {"method": "GET", "url": "u"}, "response": None}


def environment(client, project):
    data = {"project_id": project, "name": "Тест"}
    return client.post("/api/environments", json=data).json()["id"]


def variables(client, project):
    items = client.get(f"/api/projects/{project}/environments").json()[0]["variables"]
    return {item["key"]: item for item in items}


def execute(client, project, env, **spec):
    data = {"project_id": project, "environment_id": env, "spec": spec}
    return client.post("/api/execute", json=data)


def test_captures_reach_the_next_request(client, project, echo_url):
    env = environment(client, project)
    captures = [
        {"variable": "first_id", "path": "$.items[0].id"},
        {"variable": "access_token", "source": "header", "path": "content-type"},
        {"variable": "nothing", "path": "$.absent"},
    ]
    result = execute(client, project, env, url=f"{echo_url}/a", captures=captures).json()
    assert result["captured"] == ["first_id", "access_token"]
    assert [item["problem"] for item in result["assertions"]] == ["value_not_found"]
    stored = variables(client, project)
    assert stored["first_id"]["value"] == "1"
    assert stored["access_token"]["secret"]
    echoed = execute(client, project, env, url=f"{echo_url}/{{{{first_id}}}}").json()
    assert echoed["url"].endswith("/1")


def test_scripts_set_variables_headers_and_tests(client, project, echo_url):
    env = environment(client, project)
    scripts = {
        "pre": (
            "pm.environment.set('who', 'me');pm.request.headers.add({key: 'X-A', value: '{{who}}'})"
        ),
        "post": """
            const body = pm.response.json();
            pm.test('header', () => pm.expect(body.headers['x-a']).to.equal('me'));
            pm.test('fails', () => pm.expect(body.items).to.have.length(5));
            pm.environment.set('last', body.items[1].id);
            console.log('done', pm.response.code);
        """,
    }
    result = execute(client, project, env, url=echo_url, scripts=scripts).json()
    assert [item["passed"] for item in result["assertions"]] == [True, False]
    assert result["console"] == ["done 200"]
    assert variables(client, project)["last"]["value"] == "2"


def test_script_errors_are_reported(client, project, echo_url):
    broken = execute(client, project, None, url=echo_url, scripts={"pre": "nope("})
    assert broken.json()["error"]["code"] == "script_failed"
    after = execute(client, project, None, url=echo_url, scripts={"post": "throw new Error('x')"})
    assert after.json()["error"]["code"] == "script_failed"


def test_the_sandbox_has_no_system_and_stops_loops():
    found = run_script("console.log(typeof std, typeof os, typeof require, typeof fetch)", PAYLOAD)
    assert found.console == ["undefined undefined undefined undefined"]
    try:
        run_script("while (true) {}", PAYLOAD)
    except ScriptError as error:
        assert "interrupted" in str(error)
    else:
        raise AssertionError("The loop went on")
