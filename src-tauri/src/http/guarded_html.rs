//! 남이 만든 HTML 을 상한을 두고 파싱한다(http/scrape). 파서는 열린 태그가 깊을수록 태그마다 느려지고, 안 닫은 꾸밈 태그를 문단마다
//! 다시 만들어 적은 글로 수백만 노드를 만들 수 있다. 원문을 따로 훑어 어림하면 파서와 어긋나 빠져나가므로, 진짜 파서가 만드는
//! 트리를 옆에서 세고(Counting) 조금씩 먹이며 넘으면 그만둔다.

use html5ever::interface::{ElementFlags, NodeOrText, QuirksMode, TreeSink};
use html5ever::tendril::{StrTendril, TendrilSink};
use html5ever::{Attribute, QualName};
use scraper::{Html, HtmlTreeSink};
use std::borrow::Cow;
use std::cell::{Cell, RefCell};
use std::time::{Duration, Instant};

type Id = <HtmlTreeSink as TreeSink>::Handle;

/// 브라우저도 이쯤에서 더 겹치지 않는다(보통 페이지는 100겹 안팎)
const MAX_DEPTH: u32 = 512;
/// 노드와 속성을 같이 센다(안 닫은 꾸밈 태그는 속성째 다시 만들어진다)
const MAX_NODES: usize = 400_000;
/// 한 태그에서 남기는 속성 수. 보통 열 개 안팎이다
const MAX_ATTRS: usize = 64;
const MAX_TIME: Duration = Duration::from_secs(10);
/// 한 번에 먹이는 양. 상한을 넘고도 더 만드는 것은 이 한 덩이만큼뿐이다
const CHUNK: usize = 1024;

struct Counting {
    sink: HtmlTreeSink,
    /// 노드마다 깊이
    depth: RefCell<std::collections::HashMap<Id, u32>>,
    nodes: Cell<usize>,
    deepest: Cell<u32>,
}

impl Counting {
    fn made(&self, id: Id) -> Id {
        self.nodes.set(self.nodes.get() + 1);
        id
    }
    /// 속성을 세고(자르기 전 수로) 담을 만큼만 남긴다. 자른 뒤 버퍼도 줄인다 — 안 줄이면 수천 개 자리가 노드마다 남는다.
    /// 이미 상한을 넘었으면 하나도 안 담는다(이번 덩이가 끝나야 그만두므로)
    fn few(&self, mut attrs: Vec<Attribute>) -> Vec<Attribute> {
        self.nodes.set(self.nodes.get() + attrs.len());
        attrs.truncate(if self.nodes.get() > MAX_NODES { 0 } else { MAX_ATTRS });
        attrs.shrink_to_fit();
        attrs
    }
    fn at(&self, id: &Id) -> u32 {
        self.depth.borrow().get(id).copied().unwrap_or(0)
    }
    fn put(&self, child: &NodeOrText<Id>, depth: u32) {
        match child {
            NodeOrText::AppendNode(n) => {
                self.depth.borrow_mut().insert(*n, depth);
                self.deepest.set(self.deepest.get().max(depth));
            }
            NodeOrText::AppendText(_) => self.nodes.set(self.nodes.get() + 1),
        }
    }
}

impl TreeSink for Counting {
    type Handle = Id;
    type Output = Html;
    type ElemName<'a> = <HtmlTreeSink as TreeSink>::ElemName<'a>;

    fn finish(self) -> Html {
        self.sink.finish()
    }
    fn parse_error(&self, msg: Cow<'static, str>) {
        self.sink.parse_error(msg)
    }
    fn get_document(&self) -> Id {
        self.sink.get_document()
    }
    fn elem_name<'a>(&'a self, target: &'a Id) -> Self::ElemName<'a> {
        self.sink.elem_name(target)
    }
    fn create_element(&self, name: QualName, attrs: Vec<Attribute>, flags: ElementFlags) -> Id {
        let attrs = self.few(attrs);
        self.made(self.sink.create_element(name, attrs, flags))
    }
    fn create_comment(&self, text: StrTendril) -> Id {
        self.made(self.sink.create_comment(text))
    }
    fn create_pi(&self, target: StrTendril, data: StrTendril) -> Id {
        self.made(self.sink.create_pi(target, data))
    }
    fn append(&self, parent: &Id, child: NodeOrText<Id>) {
        self.put(&child, self.at(parent) + 1);
        self.sink.append(parent, child)
    }
    fn append_based_on_parent_node(&self, element: &Id, prev: &Id, child: NodeOrText<Id>) {
        self.put(&child, self.at(element).max(self.at(prev)) + 1);
        self.sink.append_based_on_parent_node(element, prev, child)
    }
    fn append_before_sibling(&self, sibling: &Id, child: NodeOrText<Id>) {
        self.put(&child, self.at(sibling));
        self.sink.append_before_sibling(sibling, child)
    }
    fn append_doctype_to_document(&self, name: StrTendril, public_id: StrTendril, system_id: StrTendril) {
        self.sink.append_doctype_to_document(name, public_id, system_id)
    }
    fn mark_script_already_started(&self, node: &Id) {
        self.sink.mark_script_already_started(node)
    }
    fn pop(&self, node: &Id) {
        self.sink.pop(node)
    }
    fn get_template_contents(&self, target: &Id) -> Id {
        self.sink.get_template_contents(target)
    }
    fn same_node(&self, x: &Id, y: &Id) -> bool {
        self.sink.same_node(x, y)
    }
    fn set_quirks_mode(&self, mode: QuirksMode) {
        self.sink.set_quirks_mode(mode)
    }
    fn add_attrs_if_missing(&self, target: &Id, attrs: Vec<Attribute>) {
        let attrs = self.few(attrs); // <html>·<body> 를 되풀이해도 한 번에 이만큼만 붙는다
        self.sink.add_attrs_if_missing(target, attrs)
    }
    fn remove_from_parent(&self, target: &Id) {
        self.sink.remove_from_parent(target)
    }
    fn reparent_children(&self, node: &Id, new_parent: &Id) {
        self.sink.reparent_children(node, new_parent)
    }
}

/// 상한 안이면 트리, 넘으면 None
pub fn parse(html: &str) -> Option<Html> {
    let sink = Counting { sink: HtmlTreeSink::new(Html::new_document()), depth: Default::default(), nodes: Cell::new(0), deepest: Cell::new(0) };
    let mut parser = html5ever::parse_document(sink, Default::default());
    let started = Instant::now();
    let mut rest = html;
    while !rest.is_empty() {
        let mut n = CHUNK.min(rest.len());
        while !rest.is_char_boundary(n) {
            n += 1;
        }
        parser.process(StrTendril::from_slice(&rest[..n]));
        rest = &rest[n..];
        let s = &parser.tokenizer.sink.sink;
        if s.deepest.get() > MAX_DEPTH || s.nodes.get() > MAX_NODES || started.elapsed() > MAX_TIME {
            return None;
        }
    }
    Some(parser.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tree_is_the_same_as_the_plain_parser() {
        let h = "<!doctype html><title>가나</title><p>한 <b>둘<p>셋</b> 넷<table><tr><td>a<div>b</table><script>if(a<b){}</script><ul><li>x<li>y</ul>".repeat(60);
        assert_eq!(parse(&h).unwrap().html(), Html::parse_document(&h).html());
    }

    #[test]
    fn kept_attributes_take_no_more_room_than_their_count() {
        let c = Counting { sink: HtmlTreeSink::new(Html::new_document()), depth: Default::default(), nodes: Cell::new(0), deepest: Cell::new(0) };
        let one = || Attribute { name: QualName::new(None, "".into(), "a".into()), value: StrTendril::new() };
        let kept = c.few((0..3900).map(|_| one()).collect());
        assert_eq!((kept.len(), c.nodes.get()), (MAX_ATTRS, 3900));
        assert!(kept.capacity() < MAX_ATTRS * 2, "{}", kept.capacity());
        c.nodes.set(MAX_NODES);
        assert_eq!(c.few(vec![one()]).capacity(), 0);
    }

    #[test]
    fn pages_built_to_blow_up_are_refused_quickly() {
        let t = Instant::now();
        let attrs: String = (0..5000).map(|i| format!(" a{i}=1")).collect();
        let fonts: String = (0..3000).map(|i| format!("<b x={i}>")).collect();
        for h in [
            "<div>".repeat(200_000),
            "<div></x>".repeat(100_000), // 짝이 안 맞는 닫는 태그로 어림을 속이던 꼴
            format!("{fonts}{}", "<p>a".repeat(200_000)), // 안 닫은 꾸밈 태그를 문단마다 다시 만든다
            (0..400).map(|i| format!("<b x={i}>")).chain((0..200_000).map(|_| "<p>a".to_string())).collect(),
            format!("<p><b{attrs}>{}", "<p>a".repeat(20_000)), // 속성이 많은 꾸밈 태그
            format!("<p>{}{}", format!("<b{attrs}>").repeat(70), "<p>a".repeat(20_000)),
            "<svg><p>".repeat(100_000) + &"<br>a".repeat(400_000),
        ] {
            assert!(parse(&h).is_none(), "{}", &h[..40]);
        }
        assert!(t.elapsed().as_secs() < 30, "{:?}", t.elapsed());
        assert!(parse(&"<p>한 줄<br><a href=/x>링크</a></p>".repeat(20_000)).is_some());
    }
}
