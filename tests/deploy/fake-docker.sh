#!/usr/bin/env bash
# Stand-in for `docker` in tests/deploy: just enough of build, image, run,
# exec, rm and compose for deploy/deploy.sh, with state in $FAKE_DOCKER_STATE:
#   calls               every invocation, one per line
#   images              personal-website tags, newest first
#   site                the tag `site` runs (no file: not running)
#   build-fail          present: builds fail
#   candidate-unhealthy present: the candidate's checks fail
#   site-unhealthy      tags whose `site` container fails its checks
set -u
state="$FAKE_DOCKER_STATE"
touch "$state/images"
echo "$*" >>"$state/calls"

tag_of() { echo "${1#personal-website:}"; }

case "$1" in
  build)
    [[ -f "$state/build-fail" ]] && { echo "npm run build failed" >&2; exit 1; }
    tag=""
    while (($#)); do [[ "$1" == --tag ]] && tag="$(tag_of "$2")"; shift; done
    { echo "$tag"; grep -vx "$tag" "$state/images"; } >"$state/images.new"
    mv "$state/images.new" "$state/images"
    ;;
  image)
    case "$2" in
      inspect) grep -qx "$(tag_of "$3")" "$state/images" ;;
      ls) cat "$state/images" ;;
      rm) grep -vx "$(tag_of "$3")" "$state/images" >"$state/images.new"; mv "$state/images.new" "$state/images" ;;
      prune) ;;
    esac
    ;;
  inspect)
    format=""
    shift
    while [[ "${1:-}" == -* ]]; do
      [[ "$1" == --format ]] && { format="$2"; shift 2; continue; }
      shift
    done
    target="${1:-}"
    case "$format" in
      *".Name"*)
        service="${target%%-*}"
        echo "/personal-website-$service-1"
        ;;
      *".State.Running"*)
        if [[ "$target" == *-candidate ]]; then
          [[ -f "$state/candidate" ]] && echo true || echo false
        else
          if [[ "$target" == *-1 ]]; then
            tmp="${target%-1}"; service="${tmp##*-}"
          else
            service="${target%%-*}"
          fi
          [[ -f "$state/$service" ]] && echo true || echo false
        fi
        ;;
    esac
    ;;
  run)
    touch "$state/candidate"
    echo "candidate-id"
    ;;
  exec)
    if [[ "$2" == personal-website-candidate ]]; then
      [[ ! -f "$state/candidate-unhealthy" ]]
    else
      running="$(cat "$state/site" 2>/dev/null)"
      ! grep -qx "$running" "$state/site-unhealthy" 2>/dev/null
    fi
    ;;
  stop)
    target="${*: -1}"
    if [[ "$target" == *-candidate ]]; then
      rm -f "$state/candidate"
    elif [[ "$target" == *-1 ]]; then
      tmp="${target%-1}"; rm -f "$state/${tmp##*-}"
    fi
    ;;
  rm)
    target="${*: -1}"
    [[ "$target" == *-candidate ]] && rm -f "$state/candidate"
    ;;
  compose)
    shift
    envfile=""
    while [[ "${1:-}" == -* ]]; do
      [[ "$1" == --env-file ]] && envfile="$2"
      shift 2
    done
    command="$1"; shift
    [[ "$command" == version ]] && exit 0
    named=()
    for arg in "$@"; do [[ "$arg" == -* || "$arg" == running ]] || named+=("$arg"); done
    ((${#named[@]} == 0)) && named=(site cloudflared)
    case "$command" in
      up)
        sha="${SITE_SHA:-$(grep '^SITE_SHA=' "$envfile" | tail -n 1 | cut -d= -f2)}"
        for service in "${named[@]}"; do
          if [[ "$service" == cloudflared ]]; then
            echo "running" >"$state/cloudflared"
            continue
          fi
          [[ -n "$sha" ]] && grep -qx "$sha" "$state/images" || { echo "no such image: $sha" >&2; exit 1; }
          echo "$sha" >"$state/site"
        done
        ;;
      down) rm -f "$state/site" "$state/cloudflared" ;;
      ps) for service in "${named[@]}"; do [[ -f "$state/$service" ]] && echo "$service-$(cut -c1-12 "$state/$service")"; done ;;
    esac
    ;;
esac
exit $?
