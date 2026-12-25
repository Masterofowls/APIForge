"""Real requests to Postman Echo and httpbin. Run them with: uv run pytest -m network"""

import time
from dataclasses import replace

import pytest

from app.modules.samples import service as samples

pytestmark = pytest.mark.network
RUN_LIMIT = 90


def run_samples(client, project):
    prepared = client.post(f"/api/projects/{project}/samples").json()
    data = {"environment_id": prepared["environment_id"]}
    run = client.post(f"/api/collections/{prepared['collection_id']}/runs", json=data).json()
    deadline = time.monotonic() + RUN_LIMIT
    while time.monotonic() < deadline:
        report = client.get(f"/api/runs/{run['id']}").json()
        if report["status"] != "running":
            return prepared["service"], report
        time.sleep(0.2)
    pytest.fail("The run did not finish in time")


def failures(report):
    return [
        (item["request_name"], item["status_code"], item["error"], item["assertions"])
        for item in report["results"]
        if not item["passed"]
    ]


@pytest.mark.parametrize("service", samples.SERVICES, ids=lambda service: service.name)
def test_every_sample_passes(client, project, monkeypatch, service):
    if not samples.is_available(service):
        pytest.skip(f"{service.name} is unavailable")
    monkeypatch.setattr(samples, "SERVICES", [service])
    name, report = run_samples(client, project)
    assert name == service.name
    assert failures(report) == []
    assert report["passed"] == len(samples.sample_requests())


def test_uses_the_second_service_when_the_first_is_down(client, project, monkeypatch):
    first, second = samples.SERVICES
    if not samples.is_available(second):
        pytest.skip(f"{second.name} is unavailable")
    down = replace(first, base_url="https://unavailable.invalid")
    monkeypatch.setattr(samples, "SERVICES", [down, second])
    name, report = run_samples(client, project)
    assert (name, failures(report)) == (second.name, [])
