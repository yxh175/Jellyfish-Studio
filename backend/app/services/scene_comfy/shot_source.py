"""Project existing shot cards without inventing another planning document."""
from hashlib import sha256
import json
import re
from app.services.generation_canvas.compiler import published_card_outputs


def digest(value):
    return sha256(json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()


def shot_cards(document):
    cards = {card.id: card for card in document.cards if card.type == 'direction.shot'}
    preferred = document.shot_order or ([shot.card_id for shot in document.storyboard.shots] if document.storyboard else [])
    order = list(dict.fromkeys([*preferred, *cards]))
    return [cards[key] for key in order if key in cards]


def source_values(document, card):
    outputs = published_card_outputs(document, card.id)
    designs = [item for item in outputs if getattr(item.payload, 'kind', None) == 'design']
    text = '\n\n'.join(item.payload.text for item in designs)
    duration_field = designs[0].payload.fields.estimated_duration if designs else card.estimated_duration
    duration = duration_field.text.strip() if duration_field.state not in ('empty', 'not_applicable', 'absent') else ''
    match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*(?:秒|s|seconds?)?', duration, re.IGNORECASE)
    seconds = float(match.group(1)) if match else None
    if seconds is not None and not 0 < seconds <= 3600:
        seconds = None
    # Missing references are deliberately shown in the resolved design output.
    # They require an explicit native override, never silent literal fallback.
    unresolved = any(not item.available or not item.basis_current or item.payload.reference_issues for item in designs)
    return dict(prompt=text, duration_seconds=seconds, unresolved=bool(unresolved))


def content_fingerprint(document, card):
    outputs = published_card_outputs(document, card.id)
    return digest(dict(card=card.model_dump(mode='json'), values=source_values(document, card),
        outputs=[item.model_dump(mode='json') for item in outputs]))


def source_versions(document, previous, previous_versions):
    """Server-owned epochs prevent A→B→A edits from accepting an old task."""
    before = {card.id: card for card in shot_cards(previous)}
    after = {card.id: card for card in shot_cards(document)}
    versions = dict(previous_versions or {})
    for key in before.keys() | after.keys():
        old = content_fingerprint(previous, before[key]) if key in before else None
        new = content_fingerprint(document, after[key]) if key in after else None
        versions[key] = versions.get(key, 0) + int(old != new)
    return versions


def source_token(plan, document, card):
    return digest([plan.version, document.id, card.id, getattr(document, '_comfy_versions', {}).get(card.id, 0),
                   content_fingerprint(document, card)])
