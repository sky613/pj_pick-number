create function public.catalog_list(p_category text,p_search text,p_sort text,p_status text,p_offset integer default 0,p_limit integer default 25)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(list)-'sort_deadline'-'sort_popular' order by sort_deadline,sort_popular desc,created_at desc,id),'[]')
  from (
    select e.*,public.catalog_event(e.id) catalog,
    case when p_sort='deadline' then e.end_at end sort_deadline,
    case when p_sort='popular' then e.entry_count end sort_popular
    from public.events e join public.businesses b on b.id=e.business_id join public.brands r on r.id=e.brand_id join public.products p on p.id=e.product_id
    where public.event_visible(e.id)
      and (p_category is null or e.category=p_category)
      and (p_search is null or position(lower(left(p_search,100)) in lower(concat_ws(' ',e.title,b.name,r.name,p.name)))>0)
      and case p_status when 'open' then e.status in ('SCHEDULED','ACTIVE') and now()>=e.start_at and now()<e.end_at and e.entry_count<e.max_entries
        when 'ended' then now()>=e.end_at or e.status in ('CLOSED','DRAWING','DRAWN','COMPLETED') else true end
    order by sort_deadline,sort_popular desc,e.created_at desc,e.id
    limit greatest(1,least(p_limit,100)) offset greatest(0,least(p_offset,10000))
  ) list
$$;
revoke execute on function public.catalog_list(text,text,text,text,integer,integer) from public;
grant execute on function public.catalog_list(text,text,text,text,integer,integer) to anon,authenticated;

